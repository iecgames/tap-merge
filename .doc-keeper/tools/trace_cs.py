# doc-keeper role tracer: run by kit/lib/trace.mjs with graphify's Python in isolated mode (-I).
# Reads one JSON request on stdin:
#   { "parse": [{"file", "abs"}], "tables": {file: table}, "sources": [...], "sinks": [...], "maxHops", "maxCandidates" }
# and writes JSON lines on stdout (flushed one by one, so a killed run still leaves its finished lines):
#   {"table": file, "data": table}   for every parsed file (trace.mjs caches it per sha1 of the content)
#   {"r": id, "used", "first", "dead", "hits", "lost"} per source
#   {"stats": {...}} and {"done": true} at the end; {"error": "..."} when tree-sitter is missing.
# Tables are name-based symbol tables (classes, fields, properties, methods with parameters, locals and flattened
# events: assignments, foreach, returns and expressions); propagation follows values by name, without type resolution.
import json
import sys
import time

sys.setrecursionlimit(20000)


def out(obj):
    sys.stdout.write(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))
    sys.stdout.write("\n")
    sys.stdout.flush()


# ---------------------------------------------------------------------------------------------------------------
# Parse: tree-sitter C# -> table
# ---------------------------------------------------------------------------------------------------------------

TYPE_DECLS = {"class_declaration", "struct_declaration", "record_declaration", "record_struct_declaration", "interface_declaration"}
CONTAINERS = {"compilation_unit", "namespace_declaration", "file_scoped_namespace_declaration", "declaration_list"}
STRING_LITS = {"string_literal", "verbatim_string_literal", "raw_string_literal"}
SILENT_LITS = {"null_literal", "boolean_literal", "real_literal", "character_literal", "predefined_type", "typeof_expression", "default_expression", "sizeof_expression", "discard"}
CMP_OPS = {"==", "!=", "<", ">", "<=", ">=", "&&", "||"}


class FileParser:
    def __init__(self, src):
        self.src = src
        self.classes = []

    def txt(self, n):
        return self.src[n.start_byte:n.end_byte].decode("utf-8", "replace")

    @staticmethod
    def line(n):
        return n.start_point[0] + 1

    def type_text(self, n):
        if n is None:
            return ""
        t = self.txt(n)
        return "" if t == "var" else t

    def simple_type(self, n):
        # Dictionary<string, Sprite> -> Dictionary, A.B -> B, Sprite[] -> Sprite[]
        t = self.type_text(n)
        if "<" in t:
            t = t[: t.index("<")]
        return t.split(".")[-1].strip()

    def name_of(self, n):
        if n is None:
            return ""
        if n.type == "generic_name":
            for c in n.named_children:
                if c.type == "identifier":
                    return self.txt(c)
        if n.type in ("qualified_name", "alias_qualified_name"):
            return self.name_of(n.named_children[-1]) if n.named_children else self.txt(n)
        return self.txt(n)

    # ----- declarations -----
    def walk_decls(self, n):
        for c in n.named_children:
            if c.type in TYPE_DECLS:
                self.type_decl(c)
            elif c.type in CONTAINERS:
                self.walk_decls(c)

    def type_decl(self, n):
        name = self.name_of(n.child_by_field_name("name"))
        bases = []
        cls = {"n": name, "l": self.line(n), "b": bases, "f": {}, "p": {}, "m": []}
        self.classes.append(cls)
        for c in n.named_children:
            if c.type == "base_list":
                for b in c.named_children:
                    bn = self.name_of(b) if b.type != "primary_constructor_base_type" else self.name_of(b.named_children[0])
                    if bn:
                        bases.append(bn)
        init = self.new_method(cls, "<init>", n)
        body = n.child_by_field_name("body")
        if body is None:
            return
        for m in body.named_children:
            t = m.type
            if t in TYPE_DECLS:
                self.type_decl(m)
            elif t == "field_declaration":
                vd = next((c for c in m.named_children if c.type == "variable_declaration"), None)
                if vd is None:
                    continue
                ty = self.type_text(vd.child_by_field_name("type"))
                for d in vd.named_children:
                    if d.type != "variable_declarator":
                        continue
                    fname = self.name_of(d.child_by_field_name("name"))
                    cls["f"][fname] = [ty, self.line(d)]
                    val = self.declarator_value(d)
                    if val is not None:
                        self.cur = init
                        init["b"].append(["a", self.line(d), ["n", fname], self.ex(val)])
            elif t == "property_declaration":
                self.property(cls, m, init)
            elif t in ("method_declaration", "constructor_declaration", "local_function_statement", "operator_declaration", "conversion_operator_declaration"):
                mname = name if t == "constructor_declaration" else self.name_of(m.child_by_field_name("name"))
                self.method(cls, mname, m)
        if not init["b"]:
            cls["m"].remove(init)

    def declarator_value(self, d):
        name = d.child_by_field_name("name")
        for c in d.named_children:
            if c == name or c.type in ("bracketed_argument_list",):
                continue
            if c.type == "equals_value_clause":
                return c.named_children[0] if c.named_children else None
            return c
        return None

    def new_method(self, cls, name, n, params=None, ptypes=None, req=None, va=False):
        params = params or []
        m = {"n": name, "l": self.line(n), "p": params, "pt": ptypes or [""] * len(params), "rq": len(params) if req is None else req, "va": va, "lo": {}, "b": []}
        cls["m"].append(m)
        return m

    def params_of(self, pl):
        names, types, req, va, outs = [], [], 0, False, []
        if pl is None:
            return names, types, req, va, outs
        for p in pl.named_children:
            if p.type != "parameter":
                continue
            names.append(self.name_of(p.child_by_field_name("name")))
            types.append(self.type_text(p.child_by_field_name("type")))
            if any(c.type in ("modifier", "out") and self.txt(c) == "out" for c in p.children):
                outs.append(len(names) - 1)
            has_default = any(c.type == "equals_value_clause" for c in p.named_children) or "=" in self.txt(p)
            is_params = any(c.type == "modifier" and self.txt(c) == "params" for c in p.children) or self.txt(p).startswith("params ")
            if is_params:
                va = True
            elif not has_default:
                req += 1
        return names, types, req, va, outs

    def method(self, cls, name, n):
        params, types, req, va, outs = self.params_of(n.child_by_field_name("parameters"))
        m = self.new_method(cls, name, n, params, types, req, va)
        if outs:
            m["o"] = outs
        prev_cls = getattr(self, "cls", None)
        self.cls = cls
        self.body(m, n.child_by_field_name("body"))
        self.cls = prev_cls

    def body(self, m, body):
        if body is None:
            return
        prev = getattr(self, "cur", None)
        self.cur = m
        for i, t in enumerate(m["pt"]):
            m["lo"][m["p"][i]] = t
        if body.type == "arrow_expression_clause":
            e = body.named_children[0] if body.named_children else None
            if e is not None:
                m["b"].append(["r", self.line(e), self.ex(e)])
        else:
            self.st(body)
        self.cur = prev

    def property(self, cls, n, init):
        pname = self.name_of(n.child_by_field_name("name"))
        ty = self.type_text(n.child_by_field_name("type"))
        auto = True
        acc = n.child_by_field_name("accessors")
        value = n.child_by_field_name("value")
        prev_cls = getattr(self, "cls", None)
        self.cls = cls
        if acc is not None:
            for a in acc.named_children:
                if a.type != "accessor_declaration":
                    continue
                kw = ""
                for c in a.children:
                    if c.type in ("get", "set", "init"):
                        kw = c.type
                        break
                    if not c.is_named and c.type not in ("[", "]"):
                        kw = c.type
                        break
                if not kw:
                    kw = self.txt(a).split("{")[0].split("=>")[0].strip().split()[-1] if self.txt(a).strip() else ""
                b = a.child_by_field_name("body")
                if b is None:
                    continue
                auto = False
                if kw == "get":
                    m = self.new_method(cls, "get_" + pname, a)
                    m["g"] = pname
                    self.body(m, b)
                elif kw in ("set", "init"):
                    m = self.new_method(cls, "set_" + pname, a, ["value"], [ty], 1)
                    m["s"] = pname
                    self.body(m, b)
        if value is not None:  # Sprite Icon => expr;
            auto = False
            m = self.new_method(cls, "get_" + pname, n)
            m["g"] = pname
            self.body(m, value)
        for c in n.named_children:
            if c.type == "equals_value_clause" and c.named_children:
                self.cur = init
                init["b"].append(["a", self.line(c), ["n", pname], self.ex(c.named_children[0])])
        self.cls = prev_cls
        cls["p"][pname] = [ty, self.line(n), 1 if auto else 0]

    # ----- statements -----
    def emit(self, ev):
        self.cur["b"].append(ev)

    def local(self, name, ty=""):
        if name:
            self.cur["lo"].setdefault(name, ty)

    def decl(self, vd):
        tn = vd.child_by_field_name("type")
        ty = self.type_text(tn)
        for d in vd.named_children:
            if d.type != "variable_declarator":
                continue
            name = self.name_of(d.child_by_field_name("name"))
            val = self.declarator_value(d)
            vty = ty
            if not vty and val is not None and val.type == "object_creation_expression":
                vty = self.type_text(val.child_by_field_name("type"))
            self.local(name, vty)
            if val is not None:
                self.emit(["a", self.line(d), ["n", name], self.ex(val)])

    def st(self, n):
        t = n.type
        if t == "block" or t == "switch_body" or t == "switch_section" or t == "finally_clause" or t == "unsafe_statement" or t == "checked_statement":
            for c in n.named_children:
                self.st(c)
        elif t == "local_declaration_statement" or t == "using_declaration":
            for c in n.named_children:
                if c.type == "variable_declaration":
                    self.decl(c)
        elif t == "variable_declaration":
            self.decl(n)
        elif t == "expression_statement":
            for e in n.named_children:
                self.expr_stmt(e)
        elif t == "return_statement" or t == "arrow_expression_clause":
            for e in n.named_children:
                if self.lam_rets is not None:
                    self.lam_rets.append(self.ex(e))
                else:
                    self.emit(["r", self.line(e), self.ex(e)])
        elif t == "foreach_statement":
            left = n.child_by_field_name("left")
            right = n.child_by_field_name("right")
            name = self.name_of(left) if left is not None and left.type == "identifier" else ""
            if name:
                self.local(name, self.type_text(n.child_by_field_name("type")))
            if right is not None:
                self.emit(["f", self.line(n), name, self.ex(right)])
            b = n.child_by_field_name("body")
            if b is not None:
                self.st(b)
        elif t == "local_function_statement":
            cls = self.cls
            prev = self.cur
            prev_lam = self.lam_rets
            self.lam_rets = None
            self.method(cls, self.name_of(n.child_by_field_name("name")), n)
            self.cur = prev
            self.lam_rets = prev_lam
        elif t == "catch_clause":
            for c in n.named_children:
                if c.type == "catch_declaration":
                    nm = c.child_by_field_name("name")
                    if nm is not None:
                        self.local(self.txt(nm), self.type_text(c.child_by_field_name("type")))
                elif c.type == "block":
                    self.st(c)
        elif t in ("break_statement", "continue_statement", "empty_statement", "goto_statement", "comment", "constant_pattern", "case_switch_label", "default_switch_label"):
            return
        else:
            for c in n.named_children:
                ct = c.type
                if ct.endswith("_statement") or ct in ("block", "switch_body", "switch_section", "catch_clause", "finally_clause", "else_clause", "variable_declaration", "local_declaration_statement"):
                    self.st(c)
                elif ct.endswith("_pattern") or ct in ("identifier",) and t in ("labeled_statement",):
                    continue
                elif ct in ("catch_declaration", "switch_label", "case_switch_label", "default_switch_label", "when_clause"):
                    continue
                else:
                    self.emit(["e", self.line(c), self.ex(c)])

    def expr_stmt(self, e):
        x = self.ex(e)
        if x[0] == "as":
            self.emit(["a", self.line(e), x[1], x[2]])
        else:
            self.emit(["e", self.line(e), x])

    # ----- expressions -----
    def args(self, al):
        out = []
        if al is None:
            return out
        for a in al.named_children:
            if a.type != "argument":
                continue
            kids = [c for c in a.named_children if c.type != "name_colon" and not (c.type == "identifier" and c == a.child_by_field_name("name"))]
            if not kids:
                out.append(["o", []])
                continue
            out.append(self.ex(kids[-1]))
        return out

    def ex(self, n):
        t = n.type
        if t == "identifier":
            return ["n", self.txt(n)]
        if t in ("this_expression", "this", "base_expression", "base"):
            return ["this"]
        if t in ("parenthesized_expression", "checked_expression", "await_expression", "ref_expression", "expression_element", "collection_element"):
            return self.ex(n.named_children[-1]) if n.named_children else ["o", []]
        if t == "postfix_unary_expression":  # x! and x++ / x--
            return self.ex(n.named_children[0]) if self.txt(n).endswith("!") else ["o", [self.ex(c) for c in n.named_children]]
        if t == "cast_expression":
            v = n.child_by_field_name("value")
            return self.ex(v) if v is not None else ["o", []]
        if t == "as_expression":
            return self.ex(n.named_children[0])
        if t == "member_access_expression":
            obj = n.child_by_field_name("expression")
            name = self.name_of(n.child_by_field_name("name"))
            if obj is None:
                return ["m", ["this"], name]
            if obj.type in ("predefined_type",):
                return ["n", name]
            return ["m", self.ex(obj), name]
        if t == "conditional_access_expression":
            cond = n.child_by_field_name("condition")
            base = self.ex(cond) if cond is not None else ["o", []]
            rest = [c for c in n.named_children if c != cond]
            if not rest:
                return base
            return self.bound(rest[0], base)
        if t == "element_access_expression":
            return ["i", self.ex(n.child_by_field_name("expression")), self.args(n.child_by_field_name("subscript"))]
        if t == "invocation_expression":
            return self.invocation(n, None)
        if t in STRING_LITS:
            if t == "string_literal":
                return ["s", "".join(self.txt(c) for c in n.named_children if c.type == "string_literal_content")]
            s = self.txt(n)
            if t == "verbatim_string_literal":
                return ["s", s[2:-1].replace('""', '"')]
            return ["s", s.strip('"')]
        if t == "interpolated_string_expression":
            parts = []
            for c in n.named_children:
                if c.type == "interpolation":
                    parts += [self.ex(x) for x in c.named_children if x.type not in ("interpolation_brace", "interpolation_alignment_clause", "interpolation_format_clause")]
            if not parts:
                return ["s", "".join(self.txt(c) for c in n.named_children if c.type == "string_content")]
            return ["rt", parts]
        if t == "integer_literal":
            try:
                return ["k", int(self.txt(n).rstrip("uUlL"), 0)]
            except ValueError:
                return ["o", []]
        if t in SILENT_LITS:
            return ["o", []]
        if t == "binary_expression":
            kids = n.named_children
            op = ""
            for c in n.children:
                if not c.is_named:
                    op = c.type
                    break
            left = self.ex(n.child_by_field_name("left") or kids[0])
            right = self.ex(n.child_by_field_name("right") or kids[-1])
            if op == "??":
                return ["q", [left, right]]
            if op == "+" and (left[0] in ("s", "rt") or right[0] in ("s", "rt")):
                if left[0] == "s" and right[0] == "s":
                    return ["s", left[1] + right[1]]
                return ["rt", [left, right]]
            if op in CMP_OPS:
                return ["cmp", [left, right]]
            return ["o", [left, right]]
        if t in ("is_pattern_expression", "is_expression"):
            e = n.child_by_field_name("expression") or (n.named_children[0] if n.named_children else None)
            pat = n.child_by_field_name("pattern")
            if pat is not None:
                self.pattern_locals(pat)
            return ["cmp", [self.ex(e)] if e is not None else []]
        if t == "conditional_expression":
            return ["q", [self.ex(n.child_by_field_name("consequence")), self.ex(n.child_by_field_name("alternative"))], self.ex(n.child_by_field_name("condition"))]
        if t == "switch_expression":
            arms = []
            for c in n.named_children:
                if c.type == "switch_expression_arm" and c.named_children:
                    arms.append(self.ex(c.named_children[-1]))
            return ["q", arms]
        if t == "assignment_expression":
            op = ""
            for c in n.children:
                if not c.is_named:
                    op = c.type
                    break
            left = self.ex(n.child_by_field_name("left"))
            right = self.ex(n.child_by_field_name("right"))
            if op in ("=", "??="):
                return ["as", left, right]
            if op == "+=" and right[0] == "lam":
                return ["o", [right]]
            return ["o", [left, right]]
        if t in ("object_creation_expression", "implicit_object_creation_expression"):
            ty = self.simple_type(n.child_by_field_name("type")) if t == "object_creation_expression" else ""
            inits = []
            ini = n.child_by_field_name("initializer")
            if ini is None:
                ini = next((c for c in n.named_children if c.type == "initializer_expression"), None)
            if ini is not None:
                inits = self.inits(ini)
            return ["new", ty, self.args(n.child_by_field_name("arguments") or next((c for c in n.named_children if c.type == "argument_list"), None)), inits, self.line(n)]
        if t in ("array_creation_expression", "implicit_array_creation_expression", "stackalloc_array_creation_expression", "implicit_stackalloc_expression"):
            ini = next((c for c in n.named_children if c.type == "initializer_expression"), None)
            return ["arr", [self.ex(c) for c in ini.named_children] if ini is not None else []]
        if t == "initializer_expression":
            return ["arr", [self.ex(c) for c in n.named_children]]
        if t == "collection_expression":
            return ["arr", [self.ex(c) for c in n.named_children]]
        if t in ("lambda_expression", "anonymous_method_expression"):
            return self.lam(n)
        if t == "declaration_expression":
            nm = n.child_by_field_name("name")
            name = self.txt(nm) if nm is not None else ""
            self.local(name, self.type_text(n.child_by_field_name("type")))
            return ["out", name]
        if t in ("generic_name",):
            return ["n", self.name_of(n)]
        if t in ("qualified_name",):
            kids = n.named_children
            return ["m", self.ex(kids[0]), self.name_of(kids[-1])] if len(kids) >= 2 else ["n", self.txt(n)]
        if t == "prefix_unary_expression":
            return ["o", [self.ex(c) for c in n.named_children]]
        if t == "tuple_expression":
            return ["o", [self.ex(c.named_children[-1]) for c in n.named_children if c.named_children]]
        if t == "throw_expression":
            return ["o", [self.ex(c) for c in n.named_children]]
        return ["o", [self.ex(c) for c in n.named_children if not c.type.endswith("type") and c.type not in ("type_argument_list", "attribute_list", "modifier")]]

    def pattern_locals(self, p):
        if p.type == "declaration_pattern":
            nm = p.child_by_field_name("name")
            if nm is not None:
                self.local(self.txt(nm), self.type_text(p.child_by_field_name("type")))
        for c in p.named_children:
            if c.type.endswith("pattern") or c.type in ("subpattern", "positional_pattern_clause", "property_pattern_clause"):
                self.pattern_locals(c)

    def bound(self, n, base):
        # The part after "?." of a conditional access, with base as its leftmost receiver.
        t = n.type
        if t == "member_binding_expression":
            return ["m", base, self.name_of(n.child_by_field_name("name"))]
        if t == "element_binding_expression":
            return ["i", base, self.args(next((c for c in n.named_children if c.type == "bracketed_argument_list"), n))]
        if t == "invocation_expression":
            return self.invocation(n, base)
        if t == "member_access_expression":
            obj = n.child_by_field_name("expression")
            return ["m", self.bound(obj, base) if obj is not None else base, self.name_of(n.child_by_field_name("name"))]
        if t == "element_access_expression":
            return ["i", self.bound(n.child_by_field_name("expression"), base), self.args(n.child_by_field_name("subscript"))]
        if t == "conditional_access_expression":
            cond = n.child_by_field_name("condition")
            inner = self.bound(cond, base) if cond is not None else base
            rest = [c for c in n.named_children if c != cond]
            return self.bound(rest[0], inner) if rest else inner
        return self.ex(n)

    def invocation(self, n, base):
        f = n.child_by_field_name("function")
        args = self.args(n.child_by_field_name("arguments"))
        recv = None
        targs = ""
        name = ""
        fn = f
        if f is not None and f.type == "conditional_access_expression":
            cond = f.child_by_field_name("condition")
            inner = self.bound(cond, base) if base is not None else self.ex(cond)
            rest = [c for c in f.named_children if c != cond]
            fn = rest[0] if rest else None
            base = inner
        if fn is None:
            return ["c", "", None, args, self.line(n), ""]
        if fn.type == "member_binding_expression":
            nm = fn.child_by_field_name("name")
            name = self.name_of(nm)
            targs = self.targs(nm)
            recv = base
        elif fn.type == "member_access_expression":
            obj = fn.child_by_field_name("expression")
            nm = fn.child_by_field_name("name")
            name = self.name_of(nm)
            targs = self.targs(nm)
            if obj is None:
                recv = ["this"]
            elif base is not None:
                recv = self.bound(obj, base)
            elif obj.type == "predefined_type":
                recv = ["n", self.txt(obj)]
            else:
                recv = self.ex(obj)
        elif fn.type in ("identifier", "generic_name"):
            name = self.name_of(fn)
            targs = self.targs(fn)
        else:
            recv = self.ex(fn)
            name = "Invoke"
        return ["c", name, recv, args, self.line(n), targs]

    def targs(self, n):
        if n is not None and n.type == "generic_name":
            for c in n.named_children:
                if c.type == "type_argument_list":
                    return self.txt(c)
        return ""

    def inits(self, ini):
        out = []
        for c in ini.named_children:
            if c.type == "assignment_expression":
                left = c.child_by_field_name("left")
                right = self.ex(c.child_by_field_name("right"))
                if left is not None and left.type == "element_binding_expression":
                    a = self.args(next((x for x in left.named_children if x.type == "bracketed_argument_list"), left))
                    out.append(["kv", a[0] if a else ["o", []], right])
                elif left is not None and left.type == "identifier":
                    out.append(["fi", self.txt(left), right])
                else:
                    out.append(right)
            elif c.type == "initializer_expression":
                kids = [self.ex(x) for x in c.named_children]
                if len(kids) == 2:
                    out.append(["kv", kids[0], kids[1]])
                else:
                    out.append(["o", kids])
            else:
                out.append(self.ex(c))
        return out

    def lam(self, n):
        params = []
        for c in n.named_children:
            if c.type == "implicit_parameter":
                params.append(self.txt(c))
            elif c.type == "parameter_list":
                params += [self.name_of(p.child_by_field_name("name")) for p in c.named_children if p.type == "parameter"]
        for p in params:
            self.local(p)
        body = n.child_by_field_name("body")
        if body is None:
            body = next((c for c in n.named_children if c.type == "block"), None)
        if body is None:
            return ["lam", params, []]
        if body.type == "block":
            prev = self.lam_rets
            self.lam_rets = []
            self.st(body)
            rets = self.lam_rets
            self.lam_rets = prev
            return ["lam", params, rets]
        return ["lam", params, [self.ex(body)]]

    lam_rets = None


def parse_file(parser, src):
    tree = parser.parse(src)
    fp = FileParser(src)
    fp.cls = None
    fp.cur = None
    fp.walk_decls(tree.root_node)
    return {"c": fp.classes}


# ---------------------------------------------------------------------------------------------------------------
# Propagation
# ---------------------------------------------------------------------------------------------------------------

POP_ANY = {"First", "FirstOrDefault", "Last", "LastOrDefault", "ElementAt", "ElementAtOrDefault", "Single", "SingleOrDefault", "Find", "FindLast",
           "Random", "GetRandom", "RandomElement", "RandomItem", "PickRandom", "GetRandomElement", "GetRandomItem", "Dequeue", "Pop", "Peek"}
KEEP = {"ToList", "ToArray", "AsEnumerable", "Where", "OrderBy", "OrderByDescending", "ThenBy", "ThenByDescending", "Distinct", "Reverse", "Take",
        "Skip", "Shuffle", "Shuffled", "Clone", "FindAll", "AsReadOnly", "Concat", "Union", "Except", "ToHashSet", "TakeWhile", "SkipWhile", "Cast", "OfType"}
STORE = {"Add": -1, "Insert": 1, "Push": 0, "Enqueue": 0, "TryAdd": -1, "AddRange": 0, "Set": -1}
IDENTITY_PROPS = {"Result", "asset", "Value", "Values", "Current", "allAssets"}
REFLECT = {"GetField", "GetProperty", "GetMember", "GetMethod", "SetValue", "GetValue", "SendMessage", "BroadcastMessage", "SendMessageUpwards", "CreateInstance", "InvokeMember"}
REFLECT_BY_NAME = {"GetField", "GetProperty", "GetMember", "GetFields", "GetProperties"}
IGNORE = {"Log", "LogWarning", "LogError", "LogFormat", "LogWarningFormat", "LogErrorFormat", "LogException", "Assert", "AreEqual", "IsNotNull", "IsNull",
          "Contains", "ContainsKey", "ContainsValue", "IndexOf", "LastIndexOf", "Remove", "RemoveAt", "Equals", "ReferenceEquals", "ToString", "GetHashCode",
          "GetInstanceID", "IsNullOrEmpty", "Format", "Join", "nameof", "Destroy", "DestroyImmediate", "DontDestroyOnLoad", "print", "Print", "StartCoroutine",
          "StopCoroutine", "IsValid", "Release", "ReleaseAsset", "UnloadAsset", "SetDirty", "RecordObject", "Count", "Any", "All", "Exists", "TrueForAll",
          "Sum", "Average", "GetComponent", "GetComponentInChildren", "TryGetComponent", "Clear", "WriteLine", "Write", "Sort", "BinarySearch", "Ping",
          "SequenceEqual", "GetAssetPath", "AssetPathToGUID", "CreateAsset", "AddObjectToAsset", "SaveAssets", "ObjectField", "PropertyField", "IsPersistent",
          "LogAssert", "Fail", "ThrowIfNull", "IsNotNullOrEmpty", "Compare", "CompareTo", "Max", "Min"}
STATIC_COLLECTION = {"Array", "Enumerable", "List", "Linq"}


class Method:
    __slots__ = ("id", "cls", "name", "params", "ptypes", "req", "va", "locals", "events", "file", "line", "getter", "setter", "outs", "names")

    def __init__(self, mid, cls, m, file):
        self.id = mid
        self.cls = cls
        self.name = m["n"]
        self.params = m["p"]
        self.ptypes = m["pt"]
        self.req = m["rq"]
        self.va = m["va"]
        self.locals = m["lo"]
        self.events = m["b"]
        self.file = file
        self.line = m["l"]
        self.getter = m.get("g")
        self.setter = m.get("s")
        self.outs = m.get("o", ())  # indexes of the `out` parameters
        self.names = None

    def label(self):
        return self.cls + "." + self.name


def walk(e, fn):
    """Calls fn on every expression node of e (lists only)."""
    if not isinstance(e, list) or not e:
        return
    fn(e)
    k = e[0]
    if k == "m":
        walk(e[1], fn)
    elif k == "i":
        walk(e[1], fn)
        for a in e[2]:
            walk(a, fn)
    elif k == "c":
        walk(e[2], fn)
        for a in e[3]:
            walk(a, fn)
    elif k in ("o", "rt", "cmp", "arr"):
        for a in e[1]:
            walk(a, fn)
    elif k == "q":
        for a in e[1]:
            walk(a, fn)
        if len(e) > 2:
            walk(e[2], fn)
    elif k == "as":
        walk(e[1], fn)
        walk(e[2], fn)
    elif k == "new":
        for a in e[2]:
            walk(a, fn)
        for a in e[3]:
            walk(a, fn)
    elif k in ("kv",):
        walk(e[1], fn)
        walk(e[2], fn)
    elif k == "fi":
        walk(e[2], fn)
    elif k == "lam":
        for a in e[2]:
            walk(a, fn)


def event_exprs(ev):
    k = ev[0]
    if k == "a":
        return (ev[2], ev[3])
    if k == "f":
        return (ev[3],)
    return (ev[2],)


def render(e, depth=0):
    if not isinstance(e, list) or not e or depth > 6:
        return "…"
    k = e[0]
    if k == "n":
        return e[1]
    if k == "this":
        return "this"
    if k == "m":
        return render(e[1], depth + 1) + "." + e[2]
    if k == "i":
        return render(e[1], depth + 1) + "[" + ", ".join(render(a, depth + 1) for a in e[2]) + "]"
    if k == "c":
        head = (render(e[2], depth + 1) + ".") if e[2] else ""
        return head + e[1] + (e[5] or "") + "(" + ("…" if e[3] else "") + ")"
    if k == "s":
        return json.dumps(e[1], ensure_ascii=False)
    if k == "k":
        return str(e[1])
    return "…"


class Acc:
    __slots__ = ("hits", "lost", "rets", "used", "first", "dead", "tail", "unread")

    def __init__(self):
        self.hits = []
        self.lost = []
        self.rets = []  # (method id, path, filters, candidates, chain, index of the `out` parameter or None for a return)
        self.used = False
        self.first = None
        self.dead = None
        self.tail = None  # the longest chain the value followed (where it ends when no sink is reached)
        self.unread = None  # {"ch", "name"}: the value is returned by a property/method no parsed code reads


def join_chain(a, b):
    out = list(a)
    for s in b:
        if not out or out[-1] != s:
            out.append(s)
    return out


MAX_HITS = 40
MAX_LOST = 10
EMPTY = Acc()


class Tracer:
    def __init__(self, tables, sinks, max_hops, max_cand):
        self.max_hops = max_hops
        self.max_cand = max_cand
        self.methods = []
        self.classes = {}
        self.by_name = {}
        self.uses = {}
        self.lits = {}
        self.owners = {}
        self.file_methods = {}
        self.memo = {}
        self.active = set()
        self.res_cache = {}
        self.assign_sinks = {}
        self.index_sinks = {}
        self.call_sinks = {}
        self.recv_sinks = {}
        for s in sinks:
            t = s.get("type")
            if t == "assign":
                for m in s["members"]:
                    self.assign_sinks[m] = s["kind"]
            elif t == "index":
                for m in s["members"]:
                    self.index_sinks[m] = s["kind"]
            elif t == "call":
                self.call_sinks.setdefault(s["method"], []).append(s)
            elif t == "recv":
                self.recv_sinks.setdefault(s["method"], []).append(s)
        for file in sorted(tables):
            for c in tables[file].get("c", []):
                info = self.classes.setdefault(c["n"], {"f": {}, "p": {}, "b": [], "m": [], "file": file})
                for k, v in c["f"].items():
                    info["f"].setdefault(k, v)
                    self.owners.setdefault(k, set()).add(c["n"])
                for k, v in c["p"].items():
                    info["p"].setdefault(k, v)
                    self.owners.setdefault(k, set()).add(c["n"])
                for b in c["b"]:
                    if b not in info["b"]:
                        info["b"].append(b)
                for m in c["m"]:
                    meth = Method(len(self.methods), c["n"], m, file)
                    self.methods.append(meth)
                    info["m"].append(meth)
                    self.by_name.setdefault(meth.name, []).append(meth)
                    self.file_methods.setdefault(file, []).append(meth)
        for meth in self.methods:
            for i, ev in enumerate(meth.events):
                names = set()

                def note(e, names=names, meth=meth, i=i):
                    k = e[0]
                    if k == "n":
                        names.add(e[1])
                    elif k == "m":
                        names.add(e[2])
                    elif k == "c":
                        names.add(e[1])
                    elif k == "s":
                        self.lits.setdefault(e[1], []).append((meth, i))
                for x in event_exprs(ev):
                    walk(x, note)
                if ev[0] == "f" and ev[2]:
                    names.add(ev[2])
                for nm in names:
                    self.uses.setdefault(nm, []).append((meth, i))

    # ----- names -----
    def ancestors(self, cls):
        seen = []
        todo = [cls]
        while todo and len(seen) < 16:
            c = todo.pop(0)
            if c in seen or c not in self.classes:
                continue
            seen.append(c)
            todo += self.classes[c]["b"]
        return seen

    def owner_in(self, cls, name):
        for c in self.ancestors(cls):
            info = self.classes[c]
            if name in info["f"] or name in info["p"]:
                return c
        return None

    def is_local(self, meth, name):
        return name in meth.locals

    def type_of(self, meth, e):
        """Declared type (simple name) of a receiver expression, or ''."""
        t = ""
        if e[0] == "n":
            if e[1] in meth.locals:
                t = meth.locals[e[1]]
            else:
                o = self.owner_in(meth.cls, e[1])
                if o:
                    info = self.classes[o]
                    t = (info["f"].get(e[1]) or info["p"].get(e[1]))[0]
        elif e[0] == "m" and e[1][0] == "this":
            o = self.owner_in(meth.cls, e[2])
            if o:
                info = self.classes[o]
                t = (info["f"].get(e[2]) or info["p"].get(e[2]))[0]
        elif e[0] == "this":
            return meth.cls
        if "<" in t:
            t = t[: t.index("<")]
        return t.split(".")[-1].strip()

    def member_owner(self, meth, recv, name):
        """The class of the member recv.name (recv None or this: the method's class), or None."""
        if recv is None or recv[0] == "this":
            return self.owner_in(meth.cls, name)
        t = self.type_of(meth, recv)
        if t in self.classes:
            o = self.owner_in(t, name)
            if o:
                return o
        owners = self.owners.get(name)
        if owners and len(owners) == 1:
            return next(iter(owners))
        return None

    def resolve(self, meth, name, argc, recv):
        key = (meth.cls, name, argc, None if recv is None else ("this" if recv[0] == "this" else self.type_of(meth, recv)))
        if key in self.res_cache:
            return self.res_cache[key]

        def fits(m):
            return m.req <= argc and (argc <= len(m.params) or m.va)
        found = []
        if recv is None or recv[0] == "this":
            for c in self.ancestors(meth.cls):
                found = [m for m in self.classes[c]["m"] if m.name == name and fits(m)]
                if found:
                    break
        elif key[3] and key[3] in self.classes:
            for c in self.ancestors(key[3]):
                found = [m for m in self.classes[c]["m"] if m.name == name and fits(m)]
                if found:
                    break
        if not found:
            found = [m for m in self.by_name.get(name, ()) if fits(m) and m.getter is None and m.setter is None]
        self.res_cache[key] = found
        return found

    # ----- results -----
    def add_hit(self, acc, h):
        if len(acc.hits) < MAX_HITS and h not in acc.hits:
            acc.hits.append(h)

    def add_lost(self, acc, why, chain):
        if len(acc.lost) >= MAX_LOST:
            return
        lo = {"why": why, "ch": chain}
        if lo not in acc.lost:
            acc.lost.append(lo)

    def merge(self, acc, sub, prefix, flt, cand):
        for h in sub.hits:
            nh = dict(h)
            nh["ch"] = join_chain(prefix, h["ch"])
            if flt:
                nh["flt"] = list(flt) + h.get("flt", [])
            if cand:
                nh["cand"] = sorted(set(cand) | set(h.get("cand", [])))
            self.add_hit(acc, nh)
        for lo in sub.lost:
            self.add_lost(acc, lo["why"], join_chain(prefix, lo["ch"]))
        for r in sub.rets:
            acc.rets.append((r[0], r[1], tuple(flt) + r[2], tuple(cand) + r[3], join_chain(prefix, r[4]), r[5]))
        if acc.dead is None and sub.dead is not None:
            acc.dead = join_chain(prefix, sub.dead)
        if acc.unread is None and sub.unread is not None:
            acc.unread = {"ch": join_chain(prefix, sub.unread["ch"]), "name": sub.unread["name"]}
        tail = join_chain(prefix, sub.tail or [])
        if acc.tail is None or len(tail) > len(acc.tail):
            acc.tail = tail

    # ----- trace -----
    def trace(self, loc, path, depth):
        key = (loc, path)
        got = self.memo.get(key)
        if got is not None:
            return got
        if key in self.active:
            return EMPTY
        self.active.add(key)
        acc = Acc()
        kind = loc[0]
        if kind == "f":
            self.trace_member(loc[1], loc[2], path, depth, acc)
        elif kind == "l":
            self.trace_local(self.methods[loc[1]], loc[2], path, depth, acc)
        elif kind == "r":
            self.trace_return(self.methods[loc[1]], path, depth, acc)
        elif kind == "o":
            self.trace_out(self.methods[loc[1]], loc[2], path, depth, acc)
        elif kind == "load":
            self.trace_load(loc, path, depth, acc)
        if kind != "l":
            rets, acc.rets = acc.rets, []
            for mid, rpath, flt, cand, ch, oi in rets:
                m = self.methods[mid]
                if depth + 1 > self.max_hops:
                    self.add_lost(acc, "hop limit", ch)
                    continue
                if oi is not None:
                    sub = self.trace(("o", mid, oi), rpath, depth + 1)
                elif m.getter:
                    sub = self.trace(("f", m.cls, m.getter), rpath, depth + 1)
                else:
                    sub = self.trace(("r", mid), rpath, depth + 1)
                # Nothing parsed (runtime code) reads this property or calls this method: the trail ends unread here.
                if sub is not EMPTY and not sub.used and not sub.hits and not sub.lost and acc.unread is None:
                    acc.unread = {"ch": list(ch), "name": m.getter or m.name}
                self.merge(acc, sub, ch, flt, cand)
        self.active.discard(key)
        self.memo[key] = acc
        return acc

    def trace_member(self, cls, name, path, depth, acc):
        owners = self.owners.get(name, set())
        unique = len(owners) == 1

        for meth, i in self.uses.get(name, ()):
            def match(e, meth=meth):
                k = e[0]
                if k == "n":
                    if e[1] == name and name not in meth.locals and self.owner_in(meth.cls, name) == cls:
                        return (path, (), (), [])
                elif k == "m" and e[2] == name:
                    r = e[1]
                    if r[0] == "this":
                        if self.owner_in(meth.cls, name) == cls:
                            return (path, (), (), [])
                    elif unique and cls in owners:
                        return (path, (), (), [])
                    else:
                        t = self.type_of(meth, r)
                        if t and t in self.classes and self.owner_in(t, name) == cls:
                            return (path, (), (), [])
                return None
            self.eval_event(meth, i, match, depth, acc)
        # Reflection on the member's name, or a member name built at runtime, in the class.
        for meth, i in self.lits.get(name, ()):
            ev = meth.events[i]
            found = []

            def seek(e):
                if e[0] == "c" and e[1] in REFLECT_BY_NAME and e[3] and e[3][0][0] == "s" and e[3][0][1] == name:
                    found.append(e[4])
            for x in event_exprs(ev):
                walk(x, seek)
            for line in found:
                acc.used = True
                acc.first = acc.first or [meth.file, line]
                self.add_lost(acc, "reflection", [[meth.file, line]])
        if not acc.used and cls in self.classes:
            for meth in self.classes[cls]["m"]:
                for ev in meth.events:
                    found = []

                    def seek2(e):
                        if e[0] == "c" and e[1] in REFLECT_BY_NAME and e[3] and e[3][0][0] != "s":
                            found.append(e[4])
                    for x in event_exprs(ev):
                        walk(x, seek2)
                    for line in found:
                        self.add_lost(acc, "string built at runtime", [[meth.file, line]])

    def trace_local(self, meth, name, path, depth, acc):
        if meth.names is None:
            meth.names = []
            for ev in meth.events:
                s = set()

                def note(e, s=s):
                    if e[0] == "n":
                        s.add(e[1])
                for x in event_exprs(ev):
                    walk(x, note)
                meth.names.append(s)

        def match(e):
            if e[0] == "n" and e[1] == name:
                return (path, (), (), [])
            return None
        for i, s in enumerate(meth.names):
            if name in s:
                self.eval_event(meth, i, match, depth, acc)
        # A value in an `out` parameter leaves the method: it goes to the caller's argument, as a return goes to the call.
        for j in meth.outs:
            if meth.params[j] == name:
                acc.rets.append((meth.id, path, (), (), [], j))

    def call_cand(self, meth, e, target):
        """Candidate labels when the call e in meth can reach target (none when it is the only one), or None."""
        if e[0] != "c" or e[1] != target.name:
            return None
        cands = self.resolve(meth, e[1], len(e[3]), e[2])
        if target not in cands or len(cands) > self.max_cand:
            return None
        return tuple(m.label() for m in cands) if len(cands) > 1 else ()

    def trace_return(self, target, path, depth, acc):
        for meth, i in self.uses.get(target.name, ()):
            def match(e, meth=meth):
                cand = self.call_cand(meth, e, target)
                return None if cand is None else (path, (), cand, [])
            self.eval_event(meth, i, match, depth, acc)

    def trace_out(self, target, j, path, depth, acc):
        """The value of target's `out` parameter j, in the argument every caller passes for it."""
        for meth, i in self.uses.get(target.name, ()):
            ev = meth.events[i]
            calls = []

            def seek(e, meth=meth, calls=calls):
                cand = self.call_cand(meth, e, target)
                if cand is not None:
                    calls.append((e, cand))
            for x in event_exprs(ev):
                walk(x, seek)
            for e, cand in calls:
                ctx = Ctx(self, meth, lambda e: None, depth, acc, ev[1])
                acc.used = True
                acc.first = acc.first or [meth.file, e[4]]
                acc.tail = acc.tail or [ctx.step]
                ctx.bind_out(e[3], j, (path, (), cand, []), e[4])

    def trace_load(self, loc, path, depth, acc):
        _, file, line, literal = loc
        for meth in self.file_methods.get(file, ()):
            for i, ev in enumerate(meth.events):
                hit = []

                def seek(e):
                    if e[0] == "c" and e[4] == line and e[3] and e[3][0][0] == "s" and e[3][0][1] == literal:
                        hit.append(e)
                for x in event_exprs(ev):
                    walk(x, seek)
                if not hit:
                    continue
                node = hit[0]

                def match(e, node=node):
                    return (path, (), (), []) if e is node else None
                self.eval_event(meth, i, match, depth, acc)
                return

    # ----- events and expressions -----
    def eval_event(self, meth, i, match, depth, acc):
        ev = meth.events[i]
        ctx = Ctx(self, meth, match, depth, acc, ev[1])
        k = ev[0]
        if k == "a":
            for v in ctx.val(ev[3]):
                ctx.assign(ev[2], v)
        elif k == "f":
            for v in ctx.val(ev[3]):
                if v[0] and v[0][0][0] == "[" and ev[2]:
                    ctx.flow(("l", meth.id, ev[2]), (v[0][1:], v[1], v[2], v[3]))
                elif v[0] and v[0][0][0] == "[":
                    ctx.dead_end()
        elif k == "r":
            for v in ctx.val(ev[2]):
                acc.rets.append((meth.id, v[0], tuple(v[1]), tuple(v[2]), join_chain([[meth.file, ev[1]]], v[3]), None))
        else:
            ctx.val(ev[2])


class Ctx:
    __slots__ = ("t", "m", "match", "depth", "acc", "line", "step")

    def __init__(self, tracer, meth, match, depth, acc, line):
        self.t = tracer
        self.m = meth
        self.match = match
        self.depth = depth
        self.acc = acc
        self.line = line
        self.step = [meth.file, line]

    def dead_end(self, line=None):
        if self.acc.dead is None:
            self.acc.dead = [[self.m.file, line or self.line]]

    def lost(self, why, v, line=None):
        self.t.add_lost(self.acc, why, join_chain([self.step], join_chain(v[3], [[self.m.file, line or self.line]])))

    def flow(self, loc, v, line=None):
        prefix = join_chain([self.step], v[3])
        if line is not None:
            prefix = join_chain(prefix, [[self.m.file, line]])
        if self.depth + 1 > self.t.max_hops:
            self.t.add_lost(self.acc, "hop limit", prefix)
            return
        sub = self.t.trace(loc, v[0], self.depth + 1)
        self.t.merge(self.acc, sub, prefix, v[1], v[2])

    def recv_info(self, r):
        if r is None:
            return None
        if r[0] == "n" and not self.t.is_local(self.m, r[1]):
            o = self.t.owner_in(self.m.cls, r[1])
            if o:
                return [o, r[1]]
        if r[0] == "m" and r[1][0] == "this":
            o = self.t.owner_in(self.m.cls, r[2])
            if o:
                return [o, r[2]]
        return None

    def hit(self, kind, v, line, recv=None, parent=None, method=None):
        h = {"s": kind, "ch": join_chain([self.step], join_chain(v[3], [[self.m.file, line]])), "m": self.m.label()}
        if method is not None:
            h["cm"] = method
        if recv is not None:
            h["rc"] = render(recv)[:80]
            ri = self.recv_info(recv)
            if ri:
                h["rv"] = ri
        if parent is not None:
            h["pa"] = render(parent)[:80]
            pi = self.recv_info(parent)
            if pi:
                h["pv"] = pi
        if v[1]:
            h["flt"] = [list(f) for f in v[1]]
        if v[2]:
            h["cand"] = sorted(set(v[2]))
        self.t.add_hit(self.acc, h)

    def user_member(self, recv, name):
        """Is recv.name a member of a parsed class (not a Unity property)?"""
        if recv[0] == "this":
            return self.t.owner_in(self.m.cls, name) is not None
        ty = self.t.type_of(self.m, recv)
        return bool(ty) and ty in self.t.classes and self.t.owner_in(ty, name) is not None

    # assignment of value v to the target expression L
    def assign(self, L, v, line=None):
        k = L[0]
        t = self.t
        if k == "n":
            name = L[1]
            if name in self.m.locals:
                self.flow(("l", self.m.id, name), v, line)
                return
            owner = t.owner_in(self.m.cls, name)
            if owner:
                self.store_member(owner, name, v, line)
                return
            self.dead_end(line)
        elif k == "m":
            recv, name = L[1], L[2]
            if name in t.assign_sinks and not self.user_member(recv, name) and not v[0]:
                self.hit(t.assign_sinks[name], v, line or self.line, recv)
                return
            owner = t.member_owner(self.m, recv, name)
            if owner:
                self.store_member(owner, name, v, line)
                return
            self.dead_end(line)
        elif k == "i":
            coll, args = L[1], L[2]
            if coll[0] == "m" and coll[2] in t.index_sinks and not v[0]:
                self.hit(t.index_sinks[coll[2]], v, line or self.line, coll[1])
                return
            sk = args[0][1] if args and args[0][0] == "s" else None
            self.assign(coll, ((("[", -1, None, sk),) + v[0], v[1], v[2], v[3]), line)
        else:
            self.dead_end(line)

    def bind_out(self, args, j, v, line=None):
        """Value v arrives in the argument passed for an `out` parameter: `out var g`, `out T g`, `out g` (not `out _`)."""
        a = args[j] if j < len(args) else ["o", []]
        if a[0] == "out":
            if a[1] and a[1] != "_":
                self.flow(("l", self.m.id, a[1]), v, line)
        elif a != ["n", "_"]:
            self.assign(a, v, line)

    def store_member(self, owner, name, v, line):
        info = self.t.classes.get(owner)
        if info and name in info["p"]:
            for m in info["m"]:
                if m.setter == name:
                    self.flow(("l", m.id, "value"), v, line)
                    return
        self.flow(("f", owner, name), v, line)

    def val(self, e):
        k = e[0]
        if k == "n" or k == "m" or k == "c":
            got = self.match(e)
            if got is not None:
                self.acc.used = True
                if self.acc.first is None:
                    self.acc.first = [self.m.file, e[4] if k == "c" else self.line]
                if self.acc.tail is None:
                    self.acc.tail = [self.step]
                if k != "c":
                    return [got]
                return self.call(e, got)
            if k == "n":
                return []
            if k == "m":
                return self.member(e)
            return self.call(e, None)
        if k == "i":
            out = []
            for v in self.val(e[1]):
                p = self.pop_index(v, e[2][0] if e[2] else ["o", []])
                if p is not None:
                    out.append(p)
            for a in e[2]:
                self.side(a)
            return out
        if k == "q":
            out = []
            for a in e[1]:
                out += self.val(a)
            if len(e) > 2:
                self.side(e[2])
            return out
        if k == "as":
            vals = self.val(e[2])
            for v in vals:
                self.assign(e[1], v)
            return vals
        if k == "new":
            return self.new(e)
        if k == "arr":
            out = []
            for a in e[1]:
                for v in self.val(a):
                    out.append(((("[", -1, None, None),) + v[0], v[1], v[2], v[3]))
            return out
        if k in ("o", "rt"):
            for a in e[1]:
                if self.val(a) and k == "o":
                    self.dead_end()
            return []
        if k == "cmp":
            for a in e[1]:
                self.val(a)
            return []
        if k == "lam":
            for a in e[2]:
                self.side(a)
            return []
        return []

    def side(self, e):
        self.val(e)

    def member(self, e):
        out = []
        name = e[2]
        for v in self.val(e[1]):
            p = v[0]
            if p and p[0][0] == "." and p[0][1] == name:
                out.append((p[1:], v[1], v[2], v[3]))
            elif p and p[0][0] == "[" and name in ("Values",):
                out.append(v)
            elif name in IDENTITY_PROPS and (not p or p[0][0] != "."):
                out.append(v)
        return out

    def pop_index(self, v, a):
        p = v[0]
        if not p or p[0][0] != "[":
            return None
        _, slot, kf, sk = p[0]
        flt = list(v[1])
        if a[0] == "k":
            if sk is not None:
                flt.append((-1, "a"))
            elif slot >= 0:
                flt.append((slot, "i", a[1]))
        elif a[0] == "s":
            if sk is not None:
                if sk != a[1]:
                    return None
            elif kf is not None and slot >= 0:
                flt.append((slot, "k", a[1], kf))
            else:
                flt.append((slot, "a"))
        else:
            flt.append((slot, "a"))
        return (p[1:], tuple(flt), v[2], v[3])

    def lam_apply(self, lam, v):
        """Values of a lambda's body when its first parameter is the element value v."""
        if not lam or lam[0] != "lam" or not lam[1]:
            return []
        pname = lam[1][0]
        outer = self.match

        def match(e):
            if e[0] == "n" and e[1] == pname:
                return v
            return outer(e)
        self.match = match
        try:
            out = []
            for b in lam[2]:
                out += self.val(b)
            return out
        finally:
            self.match = outer

    def key_field(self, lam):
        if lam and lam[0] == "lam" and lam[1] and len(lam[2]) == 1:
            b = lam[2][0]
            if b[0] == "m" and b[1] == ["n", lam[1][0]]:
                return b[2]
        return None

    def new(self, e):
        out = []
        ty, args, inits, line = e[1], e[2], e[3], e[4]
        avals = [self.val(a) for a in args]
        if ty and any(avals):
            ctors = [m for m in self.t.classes.get(ty, {}).get("m", []) if m.name == ty and m.req <= len(args) and (len(args) <= len(m.params) or m.va)]
            for j, vals in enumerate(avals):
                for v in vals:
                    if not ctors:
                        if ty not in ("List", "HashSet", "Queue", "Stack", "Dictionary"):
                            self.lost("passed to unknown method", v, line)
                        else:
                            out.append(v)
                        continue
                    for c in ctors:
                        if j < len(c.params):
                            self.flow(("l", c.id, c.params[j if j < len(c.params) else -1]), v, line)
        for it in inits:
            if it[0] == "kv":
                sk = it[1][1] if it[1][0] == "s" else None
                for v in self.val(it[2]):
                    out.append(((("[", -1, None, sk),) + v[0], v[1], v[2], v[3]))
            elif it[0] == "fi":
                for v in self.val(it[2]):
                    owner = self.t.owner_in(ty, it[1]) if ty else None
                    if owner:
                        self.store_member(owner, it[1], v, line)
                    out.append((((".", it[1]),) + v[0], v[1], v[2], v[3]))
            else:
                for v in self.val(it):
                    out.append(((("[", -1, None, None),) + v[0], v[1], v[2], v[3]))
        return out

    def call(self, e, selfval):
        t = self.t
        name, recv, args, line = e[1], e[2], e[3], e[4]
        out = []
        if selfval is not None:
            if name == "InstantiateAsync":
                self.hit("prefab", selfval, line, None, args[1] if len(args) > 1 else None)
                return []
            out.append(selfval)
        rvals = self.val(recv) if recv is not None else []
        lam_args = [a if a[0] == "lam" else None for a in args]
        avals = [[] if a[0] == "lam" else self.val(a) for a in args]
        # Collection and LINQ operations on a traced receiver.
        for v in rvals:
            p = v[0]
            if name in POP_ANY and p and p[0][0] == "[":
                out.append((p[1:], v[1] + ((p[0][1], "a"),), v[2], v[3]))
            elif name in KEEP:
                out.append(v)
            elif name == "Select" and p and p[0][0] == "[" and lam_args and lam_args[0]:
                for w in self.lam_apply(lam_args[0], (p[1:], v[1], v[2], [])):
                    out.append(((p[0],) + w[0], w[1], w[2], v[3] + w[3]))
            elif name == "ToDictionary" and p and p[0][0] == "[":
                kf = self.key_field(lam_args[0]) if lam_args else None
                head = ("[", p[0][1], kf, None)
                vlam = lam_args[1] if len(lam_args) > 1 else None
                if vlam:
                    for w in self.lam_apply(vlam, (p[1:], v[1], v[2], [])):
                        out.append(((head,) + w[0], w[1] + (() if kf else ((p[0][1], "a"),)), w[2], v[3] + w[3]))
                else:
                    out.append(((head,) + p[1:], v[1] + (() if kf else ((p[0][1], "a"),)), v[2], v[3]))
            elif name in ("TryGetValue", "GetValueOrDefault") and p and p[0][0] == "[":
                popped = self.pop_index(v, args[0] if args else ["o", []])
                if popped is None:
                    continue
                if name == "GetValueOrDefault":
                    out.append(popped)
                elif len(args) > 1 and args[1][0] == "out" and args[1][1]:
                    self.flow(("l", self.m.id, args[1][1]), popped, line)
                elif len(args) > 1 and args[1][0] == "n":
                    self.assign(args[1], popped, line)
            elif name in t.recv_sinks and not p:
                for s in t.recv_sinks[name]:
                    want = s.get("args")
                    if want == 0 and not args or want == "string" and args and args[0][0] in ("s", "rt"):
                        self.hit(s["kind"], v, line, recv)
                        break
            elif name in REFLECT:
                self.lost("reflection", v, line)
        # Array.Find(items, …), Enumerable.First(items): the collection is the first argument.
        if recv is not None and recv[0] == "n" and recv[1] in STATIC_COLLECTION and avals and avals[0]:
            for v in avals[0]:
                p = v[0]
                if name in POP_ANY and p and p[0][0] == "[":
                    out.append((p[1:], v[1] + ((p[0][1], "a"),), v[2], v[3]))
                elif name in KEEP:
                    out.append(v)
            if name in POP_ANY or name in KEEP:
                return out
        # A method called on a traced object whose asset sits in one of its fields (obj.Apply() reads obj.sprites).
        for v in rvals:
            p = v[0]
            if p and p[0][0] == "." and name not in IGNORE and name not in KEEP and name not in POP_ANY:
                owners = [c for c in sorted(t.owners.get(p[0][1], ())) if any(m.name == name for a in t.ancestors(c) for m in t.classes[a]["m"])]
                if 0 < len(owners) <= t.max_cand:
                    labels = tuple(c + "." + name for c in owners) if len(owners) > 1 else ()
                    for c in owners:
                        self.flow(("f", t.owner_in(c, p[0][1]) or c, p[0][1]), (p[1:], v[1], v[2] + labels, v[3]), line)
        # Values passed as arguments.
        if not any(avals):
            return out
        consumed = set()
        for s in t.call_sinks.get(name, ()):
            if s.get("receiver") and (recv is None or render(recv) != s["receiver"]):
                continue
            j = s.get("arg", 0)
            if j < len(avals):
                for v in avals[j]:
                    if not v[0]:
                        parent = None
                        if s.get("parent"):
                            parent = self.parent_arg(args)
                        self.hit(s["kind"], v, line, recv if s.get("onRecv") else None, parent, s["method"])
                consumed.add(j)
        if name in STORE and recv is not None:
            j = STORE[name]
            j = len(args) - 1 if j < 0 else j
            if j < len(avals) and avals[j]:
                sk = args[0][1] if name in ("Add", "TryAdd", "Set") and len(args) == 2 and args[0][0] == "s" else None
                for v in avals[j]:
                    pushed = v if name == "AddRange" else ((("[", -1, None, sk),) + v[0], v[1], v[2], v[3])
                    self.assign(recv, pushed, line)
                consumed.add(j)
        if name in REFLECT or (name == "Invoke" and len(args) == 2 and args[1][0] in ("arr", "new")):
            for j, vals in enumerate(avals):
                for v in vals:
                    self.lost("reflection", v, line)
            return out
        if name in IGNORE or name in KEEP or name in POP_ANY:
            return out
        todo = [(j, vals) for j, vals in enumerate(avals) if vals and j not in consumed]
        if not todo:
            return out
        cands = t.resolve(self.m, name, len(args), recv)
        if not cands:
            for j, vals in todo:
                for v in vals:
                    self.lost("passed to unknown method", v, line)
            return out
        if len(cands) > t.max_cand:
            for j, vals in todo:
                for v in vals:
                    self.lost("passed to unknown method, %d candidates" % len(cands), v, line)
            return out
        labels = tuple(m.label() for m in cands) if len(cands) > 1 else ()
        for j, vals in todo:
            for v in vals:
                for c in cands:
                    if not c.params:
                        continue
                    pj = j if j < len(c.params) else len(c.params) - 1
                    if pj in c.outs:  # `out g`: the callee never reads what g held
                        continue
                    pv = (v[0], v[1], v[2] + labels, v[3])
                    prefix = join_chain([self.step], join_chain(v[3], [[self.m.file, line]]))
                    if self.depth + 1 > t.max_hops:
                        t.add_lost(self.acc, "hop limit", prefix)
                        continue
                    sub = t.trace(("l", c.id, c.params[pj]), pv[0], self.depth + 1)
                    # Hits and losts of the callee join this trace; its returns become the value of this call.
                    part = Acc()
                    part.hits, part.lost, part.dead, part.tail = sub.hits, sub.lost, sub.dead, sub.tail
                    t.merge(self.acc, part, prefix, pv[1], pv[2])
                    for mid, rpath, rflt, rcand, rch, oi in sub.rets:
                        if mid == c.id:
                            rv = (rpath, tuple(pv[1]) + rflt, tuple(pv[2]) + rcand, join_chain(join_chain(v[3], [[self.m.file, line]]), rch))
                            if oi is None:
                                out.append(rv)
                            else:
                                self.bind_out(args, oi, rv)
                        else:
                            self.acc.rets.append((mid, rpath, tuple(pv[1]) + rflt, tuple(pv[2]) + rcand, join_chain(prefix, rch), oi))
        return out

    def parent_arg(self, args):
        n = len(args)
        if n == 2:
            return args[1]
        if n == 3 and args[2][0] == "o" and not args[2][1]:
            return args[1]
        if n >= 4:
            return args[3]
        return None


def path_of(steps):
    out = []
    for s in steps:
        if s[0] == "[":
            out.append(("[", s[1], None, None))
        else:
            out.append((".", s[1]))
    return tuple(out)


def run_sources(tracer, sources):
    for src in sources:
        sid = src.get("id")
        # One source that trips the tracer (an unexpected tree shape) is reported and the others still run.
        try:
            path = path_of(src.get("path", []))
            if src["kind"] == "field":
                owner = tracer.owner_in(src["cls"], src["field"]) if src["cls"] in tracer.classes else None
                if owner is None:
                    out({"r": sid, "used": False, "first": None, "dead": None, "hits": [], "lost": [], "missing": "class" if src["cls"] not in tracer.classes else "field"})
                    continue
                acc = tracer.trace(("f", owner, src["field"]), path, 0)
            else:
                acc = tracer.trace(("load", src["file"], src["line"], src["literal"]), path, 0)
            msg = {"r": sid, "used": acc.used, "first": acc.first, "dead": acc.dead, "tail": acc.tail, "unread": acc.unread, "hits": acc.hits, "lost": acc.lost}
        except Exception as e:  # noqa: BLE001
            # The failed trace left its keys in the recursion guard; later sources must not see them as in progress.
            tracer.active.clear()
            msg = {"r": sid, "lost": [], "hits": [], "error": str(e)[:200]}
        out(msg)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    req = json.loads(sys.stdin.buffer.read())
    try:
        import tree_sitter
        import tree_sitter_c_sharp
    except Exception as e:  # noqa: BLE001
        out({"error": "tree-sitter not available: %s" % e})
        return 2
    t0 = time.time()
    lang = tree_sitter.Language(tree_sitter_c_sharp.language())
    parser = tree_sitter.Parser(lang)
    tables = dict(req.get("tables") or {})
    for item in req.get("parse", []):
        try:
            with open(item["abs"], "rb") as f:
                src = f.read()
            table = parse_file(parser, src)
        except Exception as e:  # noqa: BLE001
            table = {"c": [], "err": str(e)[:200]}
        tables[item["file"]] = table
        out({"table": item["file"], "data": table})
    t1 = time.time()
    tracer = Tracer(tables, req.get("sinks", []), int(req.get("maxHops", 8)), int(req.get("maxCandidates", 5)))
    run_sources(tracer, req.get("sources", []))
    t2 = time.time()
    out({"stats": {"parseMs": int((t1 - t0) * 1000), "traceMs": int((t2 - t1) * 1000), "parsed": len(req.get("parse", [])), "files": len(tables), "methods": len(tracer.methods)}})
    out({"done": True})
    return 0


if __name__ == "__main__":
    sys.exit(main())

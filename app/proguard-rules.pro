# Art is looked up by name at runtime (resources.getIdentifier), keep every drawable.
-keepclassmembers class **.R$drawable { public static <fields>; }

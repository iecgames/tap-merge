package com.tap.merge.idle.game

/** Display names of every art id that can show up in player-facing text. */
val NAMES: Map<String, String> = mapOf(
    "b1" to "Wheat", "b2" to "Flour sack", "b3" to "Dough ball", "b4" to "Bread roll",
    "b5" to "Croissant", "b6" to "Baguette", "b7" to "Cupcake", "b8" to "Layer cake",
    "p1" to "Bone", "p2" to "Kibble bowl", "p3" to "Ball", "p4" to "Plush toy",
    "p5" to "Collar", "p6" to "Pet bed", "p7" to "Dog house", "p8" to "Trophy",
    "tap_button" to "Button", "egg0" to "Egg", "egg1" to "Cracked egg", "egg2" to "Hatching egg",
    "puppy" to "Puppy", "kitty" to "Kitty", "coin" to "Coin", "gem" to "Gem",
    "t1" to "Little button", "t2" to "Dot button", "t3" to "Star button", "t4" to "Heart button", "t5" to "Aura key",
    "ne1" to "Tiny egg", "ne2" to "Speckled egg", "ne3" to "Sky egg", "ne4" to "Rose egg",
    "dm" to "Meat", "dc" to "Dog food can", "dy" to "Yarn", "dk" to "Basket", "dq" to "Cushion",
    "dr" to "Ribbon", "db" to "Bell", "dt" to "Name tag",
    "kf1" to "Milk", "kf2" to "Fish", "kf3" to "Sushi", "kf4" to "Feast bowl",
    "kb1" to "Box", "kb2" to "Blanket", "kb3" to "Basket", "kb4" to "Cat sofa",
    "dso" to "Sock", "dsc" to "Scarf", "dsk" to "Steak", "dj" to "Treat jar", "dth" to "Thread", "dst" to "Star charm",
    "kb5" to "Sock", "kb6" to "Yarn ball", "kf5" to "Shrimp", "kf6" to "Tuna can",
    "kc1" to "Ribbon", "kc2" to "Bell", "kc3" to "Paw charm", "kc4" to "Tag", "kc5" to "Heart charm",
)

/** Tiered coins: each tier has a fixed face value. */
data class CoinTier(val id: String, val v: Double)

val COINS = listOf(CoinTier("cs1", 0.1), CoinTier("cs2", 0.5), CoinTier("cg1", 2.0), CoinTier("cg2", 10.0), CoinTier("cd", 50.0))

val NEXT_EGG = listOf("ne1", "ne2", "ne3", "ne4", "egg0")

/**
 * One level: merge every chain to its last item to evolve the tap object.
 * Roles: aura (button glow), under (cushion the pet sits on), right (bowl beside it),
 * neck (collar, waits for the hatch), next (egg chain that ends the level).
 */
data class Level(
    val kind: String,
    val name: String,
    val pet: String = "",
    val eggGoal: Int,
    val drop: Double,
    val nextDrop: Double = 0.0,
    val tapGoal: Int,
    val cost: Double,
    val roles: List<String>,
    val chains: List<List<String>>,
)

val LEVELS = listOf(
    Level(
        kind = "button", name = "Button", eggGoal = 0, drop = 0.06, nextDrop = 0.008, tapGoal = 120, cost = 1.0,
        roles = listOf("aura", "next"), chains = listOf(listOf("t1", "t2", "t3", "t4", "t5"), NEXT_EGG),
    ),
    Level(
        kind = "pet", name = "Puppy", pet = "puppy", eggGoal = 900, drop = 0.034, tapGoal = 300, cost = 1.6,
        roles = listOf("under", "right", "neck", "next"),
        chains = listOf(
            listOf("dy", "dso", "dsc", "dk", "dq", "p6"),
            listOf("p1", "dm", "dsk", "dc", "dj", "p2"),
            listOf("dth", "dr", "db", "dt", "dst", "p5"),
            NEXT_EGG,
        ),
    ),
    Level(
        kind = "pet", name = "Kitty", pet = "kitty", eggGoal = 1800, drop = 0.024, tapGoal = 600, cost = 2.2,
        roles = listOf("under", "right", "neck"),
        chains = listOf(
            listOf("kb1", "kb5", "kb2", "kb6", "kb3", "kb4"),
            listOf("kf1", "kf2", "kf5", "kf3", "kf6", "kf4"),
            listOf("kc1", "kc2", "kc3", "kc4", "kc5", "p5"),
        ),
    ),
)

const val COLS = 6
const val ROWS = 9
const val CELLS = COLS * ROWS
const val MAXLV = 12

/** No items until this many bars are filled (and Gain 3); then one guaranteed item drops. */
const val FIRST_ITEM_FILLS = 10

/** Board value of the gift tile placed on the first Home visit. */
const val GIFT_TILE = 99

/** Chance an ad-locked copy of a lone item appears on the board when an item reaches the bag. */
const val AD_ITEM_CHANCE = 0.25

const val LOOT_MAX = 30

val UPGRADES = listOf("gain", "luck", "auto")
val UPGRADE_NAMES = mapOf("gain" to "Gain", "luck" to "Luck", "auto" to "Auto")
val GATE_HINT = mapOf("luck" to "Find your first item", "auto" to "Finish the aura")
val QTIP = mapOf(
    "home" to "Coming soon: Home unlocks after your first item",
    "luck" to "Coming soon: Luck unlocks after your first item",
    "auto" to "Coming soon: Auto unlocks after you finish the aura",
    "f1" to "New feature coming soon!",
    "f2" to "New feature coming soon!",
)

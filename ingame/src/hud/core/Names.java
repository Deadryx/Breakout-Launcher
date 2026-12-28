package breakout.hud;

import java.util.*;

/** Noms français des effets et fichiers de texture des anciens objets. */
final class Names {
    private static final Map<String, String> FX = new HashMap<>(), OLD = new HashMap<>();
    static {
        String s = "speed Rapidité,movespeed Rapidité,slowness Lenteur,moveslowdown Lenteur,haste Célérité,digspeed Célérité,mining_fatigue Fatigue,digslowdown Fatigue,strength Force,damageboost Force,instant_health Soin instantané,heal Soin instantané,instant_damage Dégâts instantanés,harm Dégâts instantanés,jump_boost Sauts améliorés,jump Sauts améliorés,nausea Nausée,confusion Nausée,regeneration Régénération,resistance Résistance,fire_resistance Résistance au feu,fireresistance Résistance au feu,water_breathing Apnée,waterbreathing Apnée,invisibility Invisibilité,blindness Cécité,night_vision Vision nocturne,nightvision Vision nocturne,hunger Faim,weakness Faiblesse,poison Poison,wither Wither,health_boost Bonus de vie,healthboost Bonus de vie,absorption Absorption,saturation Satiété,glowing Surbrillance,levitation Lévitation,luck Chance,unluck Malchance,slow_falling Chute lente,conduit_power Force de conduit,dolphins_grace Grâce du dauphin,bad_omen Mauvais présage,hero_of_the_village Héros du village,darkness Obscurité,trial_omen Présage d’épreuve,raid_omen Présage de raid,wind_charged Charge de vent,weaving Tissage,oozing Suintement,infested Infestation";
        for (String e : s.split(",")) { int i = e.indexOf(' '); FX.put(e.substring(0, i), e.substring(i + 1).replace('’', '\'')); }
        for (String part : new String[] { "helmet", "chestplate", "leggings", "boots" }) for (String m : new String[] { "Cloth leather", "Chain chainmail", "Iron iron", "Diamond diamond", "Gold gold" }) { String[] q = m.split(" "); OLD.put(part + q[0], q[1] + "_" + part); }
        for (String t : new String[] { "sword", "pickaxe", "axe hatchet", "shovel", "hoe" }) { String[] k = t.split(" "); for (String m : new String[] { "Wood wood", "Stone stone", "Iron iron", "Diamond diamond", "Gold gold" }) { String[] q = m.split(" "); OLD.put((k.length > 1 ? k[1] : k[0]) + q[0], q[1] + "_" + k[0]); } }
        for (String e : "bow bow_standby,fishingRod fishing_rod_uncast,appleGold apple_golden,beefCooked beef_cooked,porkchopCooked porkchop_cooked,chickenCooked chicken_cooked,flintAndSteel flint_and_steel,enderPearl ender_pearl,yellowDust glowstone_dust,ingotIron iron_ingot,ingotGold gold_ingot,netherStalkSeeds nether_wart,potion potion_bottle_drinkable".split(",")) { String[] q = e.split(" "); OLD.put(q[0], q[1]); }
    }
    static String effect(String id) {
        String k = id.substring(id.lastIndexOf('.') + 1);
        String f = FX.get(k.toLowerCase(Locale.ROOT));
        if (f != null) return f;
        k = k.replace('_', ' ');
        return k.isEmpty() ? "?" : k.substring(0, 1).toUpperCase(Locale.ROOT) + k.substring(1);
    }
    /** Fichiers de texture possibles pour « item.minecraft.x », « block.minecraft.x », « item.helmetIron », « tile.stone »… */
    static String[] textures(String id) {
        String[] p = id.split("\\.");
        if (p.length >= 3) {
            String ns = p[1], n = p[2], a = "assets/" + ns + "/textures/item/" + n + ".png", b = "assets/" + ns + "/textures/block/" + n;
            return new String[] { a, b + ".png", b + "_front.png", b + "_side.png", b + "_top.png", "assets/" + ns + "/textures/item/" + n + "_00.png", "assets/" + ns + "/textures/item/" + n + "_standby.png" };
        }
        String n = p[p.length - 1], o = OLD.get(n);
        String i = "assets/minecraft/textures/items/", t = "assets/minecraft/textures/blocks/";
        String[] base = o != null ? new String[] { o, n } : new String[] { n };
        List<String> r = new ArrayList<>();
        for (String x : base) for (String f : new String[] { i + x, t + x, t + x + "_side", t + x + "_top" }) r.add(f + ".png");
        return r.toArray(new String[0]);
    }
}

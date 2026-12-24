package breakout.host.mixin;

import breakout.host.Bridge;
import breakout.host.InviteScreen;
import net.minecraft.class_2561;
import net.minecraft.class_310;
import net.minecraft.class_339;
import net.minecraft.class_364;
import net.minecraft.class_4185;
import net.minecraft.class_433;
import net.minecraft.class_437;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Ajoute « Inviter des amis » au menu Échap (GameMenuScreen). Noms intermediary : pas de remappage nécessaire. */
@Mixin(class_433.class)
public abstract class PauseMixin extends class_437 {
    protected PauseMixin(class_2561 title) { super(title); }

    @Inject(method = "method_25426", at = @At("TAIL"), remap = false)
    private void breakout$addButton(CallbackInfo ci) {
        class_310 mc = class_310.method_1551();
        if (!Bridge.available() || !mc.method_1496() || !((class_433) (Object) this).method_53558()) return;
        int x = field_22789 / 2 - 102, bottom = 0;
        for (class_364 c : method_25396()) {
            // seulement la colonne centrale : d'autres mods posent des boutons sur les côtés
            if (c instanceof class_4185) {
                class_339 w = (class_339) c;
                if (w.method_46426() < x + 204 && w.method_46426() + w.method_25368() > x) bottom = Math.max(bottom, w.method_46427() + w.method_25364());
            }
        }
        method_37063(class_4185.method_46430(class_2561.method_43470("Inviter des amis"), b -> mc.method_1507(new InviteScreen(this)))
            .method_46434(x, Math.min(bottom + 4, field_22790 - 22), 204, 20).method_46431());
    }
}

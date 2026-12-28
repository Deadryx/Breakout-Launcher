package breakout.hud;

/** Surface de dessin. Toutes les mesures sont en unités de HUD : la fenêtre fait 360 unités de haut. */
interface Screen {
    /** Prépare l'image. false : rien à afficher (menu ouvert, fenêtre réduite…). */
    boolean begin();
    float width();
    void scale(float x, float y, float s);
    void rect(float x, float y, float w, float h, int argb);
    void text(String s, float x, float y, int argb);
    int textWidth(String s);
    /** Icône de 16 unités. false si elle n'existe pas. */
    boolean item(Object stack, String id, float x, float y);
    void end();
    /** Touches physiques, quand les raccourcis du jeu ne sont pas connus : Z/W, Q/A, S, D, espace, clic gauche, clic droit. */
    boolean key(int i);
    String keyName(int code);
}

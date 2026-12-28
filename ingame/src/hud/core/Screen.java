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
    /** Dessine une image personnalisée (note, pochette…) avec son identifiant stable. false si pas supportée. */
    boolean image(String id, Png p, float x, float y, float w, float h);
    void end();
    /** Touches physiques : Z/W, Q/A, S, D, espace, clic gauche, clic droit. */
    boolean key(int i);
    String keyName(int code);
    /** Position de la souris en unités de HUD (y compris quand elle est libre). null si inconnue. */
    float[] mouse();
    /** true si la souris est libre (menu ouvert) : c'est à ce moment que l'on peut faire glisser les éléments. */
    boolean mouseFree();
    /** true pendant toute la durée pendant laquelle une touche est enfoncée (codes LWJGL / GLFW). */
    boolean keyCode(int code);
}

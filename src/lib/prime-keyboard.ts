/**
 * iOS n'ouvre le clavier que si un champ reçoit le focus pendant le tap. Or
 * l'écran « Ajouter » s'affiche après : on donne le focus à un champ
 * provisoire, que le vrai champ reprend en arrivant, clavier déjà ouvert.
 * À appeler dans le `onClick` d'un lien vers /ajouter.
 */
export function primeKeyboard() {
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  const input = document.createElement("input");
  input.setAttribute("aria-hidden", "true");
  input.tabIndex = -1;
  // 16 px : pas de zoom automatique.
  input.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0";
  document.body.append(input);
  input.focus({ preventScroll: true });
  setTimeout(() => input.remove(), 1500);
}

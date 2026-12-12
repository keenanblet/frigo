/** Concatène des classes en ignorant les valeurs falsy (sans dépendance). */
export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

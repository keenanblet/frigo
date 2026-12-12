/**
 * Traduction des erreurs Supabase / Postgres / réseau en messages lisibles,
 * sans jargon ni code brut (cf. docs/conception/04-ux-parcours-mvp.md § 8.3).
 */

const KNOWN_MESSAGES: Record<string, string> = {
  // Exceptions levées par les RPC de la migration
  not_authenticated: "Ta session a expiré. Reconnecte-toi.",
  invalid_or_expired_invitation: "Ce lien a expiré. Demande un nouveau lien à un membre du foyer.",
  food_not_found: "Cet aliment n'existe plus.",
  food_not_active: "Cet aliment a déjà été retiré.",
  nothing_to_restore: "Cette action a déjà été annulée.",
  food_used_in_meal: "Cet aliment a servi à un plat : il ne peut pas être remis en stock.",
  invalid_quantity: "Quantité invalide.",
  name_required: "Donne un nom au plat.",
  ingredients_required: "Choisis au moins un ingrédient.",
  too_many_ingredients: "50 ingrédients au maximum par plat.",
  duplicate_ingredient: "Un ingrédient est présent deux fois.",
  ingredient_not_found: "Un des ingrédients n'existe plus. Ferme et refais ta sélection.",
  ingredient_not_active: "Un des ingrédients n'est plus en stock. Ferme et refais ta sélection.",
  expiry_before_preparation: "La date limite tombe avant la préparation du plat.",
  prepared_at_in_future: "La date de préparation est dans le futur. Vérifie la date de ton appareil.",
  no_conservation_rule: "Pas de durée connue pour ce type de plat. Choisis une date.",
  invalid_action: "Action impossible.",
  invalid_timezone: "Fuseau horaire invalide.",
  last_owner_cannot_be_demoted: "Le foyer doit garder au moins un propriétaire.",
  household_access_denied: "Tu n'as pas accès à ce foyer.",
  category_out_of_scope: "Cette catégorie n'appartient pas à ce foyer.",
  // Supabase Auth (error.code)
  invalid_credentials: "E-mail ou mot de passe incorrect.",
  email_not_confirmed: "Confirme d'abord ton adresse avec le lien reçu par e-mail.",
  user_already_exists: "Un compte existe déjà avec cette adresse. Connecte-toi.",
  email_exists: "Un compte existe déjà avec cette adresse. Connecte-toi.",
  weak_password: "Mot de passe trop simple. Choisis-en un plus long ou plus varié.",
  otp_expired: "Ce lien n'est plus valide.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés. Patiente un peu avant de réessayer.",
  over_request_rate_limit: "Trop de tentatives. Patiente un peu avant de réessayer.",
  email_address_invalid: "Adresse e-mail invalide.",
  email_address_not_authorized: "Cette adresse ne peut pas recevoir d'e-mail pour le moment.",
  signup_disabled: "Les inscriptions sont fermées pour le moment.",
  validation_failed: "Informations invalides.",
};

type ErrorLike = { message?: unknown; code?: unknown; name?: unknown; status?: unknown };

function asErrorLike(error: unknown): ErrorLike {
  return typeof error === "object" && error !== null ? (error as ErrorLike) : {};
}

export function toUserMessage(error: unknown, fallback = "Une erreur est survenue. Réessaie."): string {
  if (!error) return fallback;
  const e = asErrorLike(error);
  const message = typeof e.message === "string" ? e.message : typeof error === "string" ? error : "";
  const code = typeof e.code === "string" ? e.code : "";

  if (e.name === "SupabaseConfigError" && message) return message;

  if (code && KNOWN_MESSAGES[code]) return KNOWN_MESSAGES[code];
  // Les RPC lèvent `raise exception 'food_not_active'` : le nom est dans le message.
  const token = message.split(":")[0]?.trim();
  if (token && KNOWN_MESSAGES[token]) return KNOWN_MESSAGES[token];

  if (/failed to fetch|fetch failed|networkerror|load failed|network request failed/i.test(message)) {
    return "Impossible de joindre le serveur. Vérifie ta connexion.";
  }
  if (code === "42501" || /row-level security|permission denied/i.test(message)) {
    return "Tu n'as pas les droits pour cette action.";
  }
  if (code === "PGRST116") return "Élément introuvable : il a peut-être été supprimé.";
  if (code === "23514" || code === "22023" || code === "23502") return "Informations invalides.";
  if (/token has expired or is invalid|otp.*(expired|invalid)/i.test(message)) {
    return KNOWN_MESSAGES.otp_expired;
  }
  if (/rate limit/i.test(message)) return KNOWN_MESSAGES.over_email_send_rate_limit;

  return fallback;
}

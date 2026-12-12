import { z } from "zod";
import { isIsoDate } from "@/lib/dates";

/** Formulaire « Modifier un aliment » : valeurs texte du DOM → valeurs de la base. */
export const foodFormSchema = z.object({
  name: z.string().trim().min(1, "Donne un nom à cet aliment.").max(120, "120 caractères au maximum."),
  expiryDate: z.string().refine(isIsoDate, "Choisis une date."),
  quantity: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{1,7}([.,]\d{1,2})?$/.test(v), "Nombre attendu, par exemple 6 ou 1,5.")
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .refine((v) => v === null || v > 0, "La quantité doit être positive."),
  unit: z.string().max(20).transform((v) => v || null),
  storage: z.enum(["fridge", "freezer", "pantry"]),
  categoryId: z.string().transform((v) => v || null),
});

export type FoodFormInput = z.input<typeof foodFormSchema>;
export type FoodFormValues = z.output<typeof foodFormSchema>;

export const FOOD_UNITS = ["g", "kg", "ml", "cl", "L"] as const;

/** Nom d'un plat préparé (mêmes limites que la colonne `foods.name`). */
export const mealNameSchema = z.string().trim().min(1, "Donne un nom au plat.").max(120, "120 caractères au maximum.");

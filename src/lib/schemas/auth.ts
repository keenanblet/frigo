import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;

const email = z
  .string()
  .trim()
  .min(1, "Saisis ton adresse e-mail.")
  .pipe(z.email("Adresse e-mail invalide."));

export const signInSchema = z.object({
  email,
  password: z.string().min(1, "Saisis ton mot de passe."),
});

export const signUpSchema = z.object({
  email,
  password: z.string().min(PASSWORD_MIN_LENGTH, `${PASSWORD_MIN_LENGTH} caractères au minimum.`),
});

export type CredentialsFormValues = z.input<typeof signInSchema>;

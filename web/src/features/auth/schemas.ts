import { z } from 'zod'

export const loginSchema = z.object({
  email: z.email('Podaj poprawny adres e-mail'),
  password: z.string().min(1, 'Podaj hasło'),
})

export type LoginValues = z.infer<typeof loginSchema>

export const registerSchema = z
  .object({
    email: z.email('Podaj poprawny adres e-mail'),
    password: z.string().min(6, 'Hasło musi mieć co najmniej 6 znaków'),
    confirmPassword: z.string().min(1, 'Powtórz hasło'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Hasła nie są takie same',
    path: ['confirmPassword'],
  })

export type RegisterValues = z.infer<typeof registerSchema>

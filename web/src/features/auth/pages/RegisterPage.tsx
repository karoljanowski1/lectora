import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { createUserWithEmailAndPassword } from 'firebase/auth'
import { Link, useNavigate } from 'react-router'

import { authErrorMessage } from '@/features/auth/errors'
import { registerSchema, type RegisterValues } from '@/features/auth/schemas'
import { AuthCard } from '@/features/auth/components/AuthCard'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { auth } from '@/lib/firebase'

const FIELDS = [
  { name: 'email', label: 'E-mail', type: 'email', autoComplete: 'email', placeholder: 'jan@student.pl' },
  { name: 'password', label: 'Hasło', type: 'password', autoComplete: 'new-password', placeholder: 'Minimum 6 znaków' },
  { name: 'confirmPassword', label: 'Powtórz hasło', type: 'password', autoComplete: 'new-password', placeholder: '' },
] as const

export function RegisterPage() {
  const navigate = useNavigate()
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: '', password: '', confirmPassword: '' },
  })

  // Bez potwierdzania e-maila: Firebase od razu loguje nowego użytkownika.
  async function onSubmit(values: RegisterValues) {
    setSubmitError(null)
    try {
      await createUserWithEmailAndPassword(auth, values.email, values.password)
      navigate('/dashboard', { replace: true })
    } catch (error) {
      setSubmitError(authErrorMessage(error))
    }
  }

  return (
    <AuthCard
      title="Załóż konto"
      description="Wystarczy e-mail i hasło."
      footer={
        <>
          Masz już konto?{' '}
          <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Zaloguj się
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
        <FieldGroup>
          {FIELDS.map((f) => (
            <Controller
              key={f.name}
              name={f.name}
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
                  <Input
                    {...field}
                    id={f.name}
                    type={f.type}
                    autoComplete={f.autoComplete}
                    placeholder={f.placeholder}
                    aria-invalid={fieldState.invalid}
                  />
                  {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                </Field>
              )}
            />
          ))}
          {submitError && (
            <p role="alert" className="text-sm text-destructive">
              {submitError}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Tworzenie konta…' : 'Załóż konto'}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}

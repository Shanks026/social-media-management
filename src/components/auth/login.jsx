import { LoginForm } from './login-form'
import { Link } from 'react-router-dom'
import AuthLayout from './AuthLayout'

export default function LoginPage() {
  return (
    <AuthLayout>
      {/* Heading */}
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Log in to Tercero</h1>
        <p className="text-sm text-muted-foreground">
          Don&apos;t have an account?{' '}
          <Link
            to="/signup"
            className="text-foreground font-medium hover:underline underline-offset-4"
          >
            Sign up
          </Link>
        </p>
      </div>

      {/* Form */}
      <LoginForm />

      {/* Policy */}
      <p className="text-xs text-muted-foreground leading-relaxed">
        By logging in, you agree to our{' '}
        <Link
          to="/policies"
          target="_blank"
          className="text-foreground underline underline-offset-4 hover:text-muted-foreground transition-colors"
        >
          policies
        </Link>
        .
      </p>
    </AuthLayout>
  )
}

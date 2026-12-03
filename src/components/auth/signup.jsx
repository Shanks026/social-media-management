import { SignupForm } from './signup-form'
import { Link } from 'react-router-dom'
import AuthLayout from './AuthLayout'

export default function SignupPage() {
  return (
    <AuthLayout>
      {/* Heading */}
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Create your account</h1>
        <p className="text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link
            to="/login"
            className="text-foreground font-medium hover:underline underline-offset-4"
          >
            Sign in
          </Link>
        </p>
      </div>

      {/* Form */}
      <SignupForm />

      {/* Policy */}
      <p className="text-xs text-muted-foreground leading-relaxed">
        By signing up, you agree to our{' '}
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

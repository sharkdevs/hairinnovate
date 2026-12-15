import { Brand, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { login } from "@/lib/auth-actions";
export const metadata = { title: "Staff sign-in" };
export default function Login() {
  return (
    <main className="login-wrap" id="main" tabIndex={-1}>
      <div className="login-aside">
        <Brand staff />
        <p className="display">
          The staff <em>workspace.</em>
        </p>
        <p>Human Hair Centre · Hair Innovate</p>
      </div>
      <div className="login-form">
        <Heading eyebrow="Staff access" title="Welcome back">
          Sign in with your staff account to open your workspace.
        </Heading>
        <ActionForm action={login}>
          <Field label="Email address">
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
            />
          </Field>
          <Field label="Password">
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              maxLength={256}
              required
            />
          </Field>
          <Field label="Authenticator code (if required)">
            <input
              name="otp"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </Field>
          <Submit>Sign in</Submit>
        </ActionForm>
      </div>
    </main>
  );
}

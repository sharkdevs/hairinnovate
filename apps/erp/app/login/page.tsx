import { Field } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { login } from "@/lib/auth-actions";
import styles from "./login.module.css";

export const metadata = { title: "Staff sign-in" };

export default function Login() {
  const today = new Intl.DateTimeFormat("en-KE", {
    dateStyle: "full",
    timeZone: "Africa/Nairobi",
  }).format(new Date());
  return (
    <main className={styles.login} id="main" tabIndex={-1}>
      <div className={styles.desk}>
        <div className={styles.wordmark}>
          <img
            src="/brand/hair-innovate-mark.svg"
            width="316"
            height="414"
            alt=""
          />
          Hair Innovate
        </div>
        <header>
          <p className={styles.eyebrow}>Staff access</p>
          <h1>Welcome back</h1>
          <p>Sign in to your Hair Innovate workspace.</p>
        </header>
        <ActionForm action={login} className={styles.credentials}>
          <Field label="Email address">
            <input
              type="email"
              name="email"
              placeholder="you@example.com"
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
              placeholder="6-digit code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </Field>
          <Submit>Sign in</Submit>
        </ActionForm>
        <details className={styles.help}>
          <summary>First time here?</summary>
          <p>
            Ask your branch administrator to create your account in Staff
            access. Use the staff email and initial password they give you. If
            your account requires a code, enter it from your authenticator app.
          </p>
        </details>
      </div>
      <div className={styles.studio}>
        <div className={styles.slip}>
          <p className={styles.eyebrow}>Today in Nairobi</p>
          {today}
        </div>
        <div className={styles.caption}>
          <span>Human Hair Centre</span>
          <p>
            From first fitting
            <br />
            to <span>final touch.</span>
          </p>
        </div>
      </div>
    </main>
  );
}

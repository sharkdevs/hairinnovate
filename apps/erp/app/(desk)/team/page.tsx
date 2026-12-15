import { Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, requirePerm, type List } from "@/lib/api";
import { createStaff, staffAccess } from "@/lib/staff-actions";
export default async function Team() {
  const u = await requirePerm("users.manage"),
    r =
      await call<
        List<{ id: string; name: string; email: string; active: boolean }>
      >("admin/users");
  return (
    <>
      <Heading eyebrow="Administration / Identity" title="Branch staff">
        Manage staff sign-in access. Disabling an account revokes its active
        sessions.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Team members</h2>
          {r.items.map((person) => (
            <details key={person.id}>
              <summary>
                {person.name} · {person.active ? "Active" : "Disabled"}
              </summary>
              <p>{person.email}</p>
              {person.id !== u.id && (
                <ActionForm
                  action={staffAccess.bind(null, person.id, !person.active)}
                >
                  <label className="check">
                    <input type="checkbox" name="confirm" required />I confirm
                    the change to {person.name}’s access.
                  </label>
                  <Submit secondary>
                    {person.active ? "Disable sign-in" : "Enable sign-in"}
                  </Submit>
                </ActionForm>
              )}
            </details>
          ))}
        </section>
        <section className="panel stack">
          <h2>Create a staff account</h2>
          <ActionForm action={createStaff}>
            <Field label="Staff name">
              <input name="name" required maxLength={120} />
            </Field>
            <Field label="Staff email">
              <input
                name="email"
                type="email"
                autoComplete="off"
                maxLength={254}
                required
              />
            </Field>
            <Field label="Approved role code">
              <input name="role" required maxLength={50} />
            </Field>
            <Field label="Initial password">
              <input
                type="password"
                autoComplete="new-password"
                name="password"
                minLength={14}
                maxLength={256}
                required
              />
            </Field>
            <Submit>Create account</Submit>
          </ActionForm>
        </section>
      </div>
    </>
  );
}

import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type { BranchStaffMember } from "@hair/contracts";
import {
  AdminPager,
  AdminSearch,
  adminListState,
} from "@/components/administration-list";
import styles from "@/components/administration-list.module.css";
import { call, requirePerm } from "@/lib/api";
import { queueQuery, type Paged, type Params } from "@/lib/queue";
import { createStaff, staffAccess } from "@/lib/staff-actions";
export default async function Team({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const u = await requirePerm("users.manage"),
    state = adminListState(await searchParams),
    r = await call<Paged<BranchStaffMember> & { assignableRoles: string[] }>(
      `admin/users?${queueQuery(state)}`,
    );
  return (
    <>
      <Heading eyebrow="Administration / Identity" title="Branch staff">
        Create accounts for your branch or select a team member to manage
        sign-in access.
      </Heading>
      <div className={styles.team}>
        <section className="panel stack">
          <div className={styles.listHeading}>
            <h2>Team members</h2>
            {r.assignableRoles.length > 0 && (
              <a href="#create-staff">Add staff</a>
            )}
          </div>
          <AdminSearch
            path="/team"
            label="Search by name, email or role"
            q={state.q}
          />
          {!r.items.length ? (
            <Empty title="No team members found">
              Try another name, email or role.
            </Empty>
          ) : (
            <div className={styles.members}>
              <div className={styles.columns} aria-hidden="true">
                <span>Staff member</span>
                <span>Roles</span>
              </div>
              {r.items.map((person) => (
                <details key={person.id}>
                  <summary>
                    <span className={styles.identity}>
                      <span>
                        {person.name}{" "}
                        <span
                          className={
                            person.active ? styles.active : styles.disabled
                          }
                        >
                          · {person.active ? "Active" : "Disabled"}
                        </span>
                      </span>
                      <span className={styles.email}>{person.email}</span>
                    </span>
                    <span className={styles.roles}>
                      <span>Roles: </span>
                      {person.roles.join(", ") || "None assigned"}
                    </span>
                  </summary>
                  {person.id === u.id ? (
                    <p className={styles.self}>
                      You cannot change your own sign-in access.
                    </p>
                  ) : (
                    <ActionForm
                      action={staffAccess.bind(null, person.id, !person.active)}
                    >
                      {person.active && (
                        <p>
                          Disabling sign-in ends all active sessions for this
                          account.
                        </p>
                      )}
                      <label className="check">
                        <input type="checkbox" name="confirm" required />I
                        confirm the change to {person.name}’s access.
                      </label>
                      <Submit secondary>
                        {person.active ? "Disable sign-in" : "Enable sign-in"}
                      </Submit>
                    </ActionForm>
                  )}
                </details>
              ))}
            </div>
          )}
          <AdminPager path="/team" q={state.q} page={r} noun="team members" />
        </section>
        <section
          className={`panel stack ${styles.create}`}
          id="create-staff"
          tabIndex={-1}
        >
          <h2>Create a staff account</h2>
          {!r.assignableRoles.length ? (
            <Empty title="No assignable roles">
              An account cannot be created without an assignable role.
            </Empty>
          ) : (
            <ActionForm action={createStaff}>
              <p className="muted">
                Choose the role this person needs. Share their initial password
                privately so they can sign in with their staff email.
              </p>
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
              <Field label="Staff role">
                <select name="role" required defaultValue="">
                  <option value="" disabled>
                    Choose a role
                  </option>
                  {r.assignableRoles.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Initial password">
                <input
                  type="password"
                  autoComplete="new-password"
                  name="password"
                  aria-describedby="password-hint"
                  minLength={14}
                  maxLength={256}
                  required
                />
              </Field>
              <p id="password-hint" className="muted">
                Use 14 to 256 characters.
              </p>
              <Submit>Create account</Submit>
            </ActionForm>
          )}
        </section>
      </div>
    </>
  );
}

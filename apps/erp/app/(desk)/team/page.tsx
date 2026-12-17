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
import { createStaff, staffAccess, staffRole } from "@/lib/staff-actions";
import { openedBy, SIGN_IN_FIELD } from "@/lib/sign-in-guard";
export default async function Team({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const u = await requirePerm("users.manage"),
    state = adminListState(await searchParams),
    r = await call<
      Paged<BranchStaffMember> & {
        assignableRoles: string[];
        correctableRoles: string[];
      }
    >(`admin/users?${queueQuery(state)}`),
    mark = openedBy(u);
  return (
    <>
      <Heading eyebrow="Administration / Identity" title="Branch staff">
        Create accounts for your branch or select a team member to manage
        sign-in access or correct their role.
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
                    <>
                      <ActionForm
                        action={staffAccess.bind(
                          null,
                          person.id,
                          !person.active,
                        )}
                      >
                        <input
                          type="hidden"
                          name={SIGN_IN_FIELD}
                          value={mark}
                        />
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
                      <RoleCorrection
                        person={person}
                        choices={r.correctableRoles}
                        mark={mark}
                      />
                    </>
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
              <input type="hidden" name={SIGN_IN_FIELD} value={mark} />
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

// Offered only for one role that the API would accept as both the current and the replaced role.
// `mark` ties the form to the administrator who opened it, as on the register.
function RoleCorrection({
  person,
  choices,
  mark,
}: {
  person: BranchStaffMember;
  choices: string[];
  mark: string;
}) {
  const [current] = person.roles;
  const others = choices.filter((code) => code !== current);
  if (
    person.roles.length !== 1 ||
    !current ||
    !choices.includes(current) ||
    !others.length
  )
    return (
      <p className={styles.self}>
        This account’s role can’t be changed here. Only a single role without
        elevated access, that you can assign, can be corrected.
      </p>
    );
  return (
    <ActionForm action={staffRole.bind(null, person.id, current)}>
      <input type="hidden" name={SIGN_IN_FIELD} value={mark} />
      <Field label="New role">
        <select name="role" required defaultValue="">
          <option value="" disabled>
            Choose a role
          </option>
          {others.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </Field>
      <p>
        Changing the role ends this account’s open sessions; its next sign-in
        uses the new role. Sign-in stays{" "}
        {person.active ? "enabled" : "disabled"}.
      </p>
      <label className="check">
        <input type="checkbox" name="confirm" required />
        Confirm changing {person.name}’s role from {current}.
      </label>
      <Submit secondary>Change role</Submit>
    </ActionForm>
  );
}

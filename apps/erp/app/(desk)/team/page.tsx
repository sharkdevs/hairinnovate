import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type { BranchStaffMember } from "@hair/contracts";
import {
  AdminPager,
  AdminSearch,
  adminListState,
} from "@/components/administration-list";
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
        Manage staff sign-in access. Disabling an account revokes its active
        sessions.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Team members</h2>
          <AdminSearch
            path="/team"
            label="Search by name, email or role"
            q={state.q}
          />
          {!r.items.length && (
            <Empty title="No team members found">
              Try another name, email or role.
            </Empty>
          )}
          {r.items.map((person) => (
            <details key={person.id}>
              <summary>
                {person.name} · {person.active ? "Active" : "Disabled"}
              </summary>
              <p>{person.email}</p>
              <p>Roles: {person.roles.join(", ") || "None assigned"}</p>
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
          <AdminPager path="/team" q={state.q} page={r} noun="team members" />
        </section>
        <section className="panel stack">
          <h2>Create a staff account</h2>
          {!r.assignableRoles.length ? (
            <Empty title="No assignable roles">
              An account cannot be created without an assignable role.
            </Empty>
          ) : (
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
                  minLength={14}
                  maxLength={256}
                  required
                />
              </Field>
              <Submit>Create account</Submit>
            </ActionForm>
          )}
        </section>
      </div>
    </>
  );
}

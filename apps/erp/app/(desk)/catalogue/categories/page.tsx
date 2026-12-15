import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, type Category, type List } from "@/lib/api";
import { saveCategory } from "@/lib/catalogue-actions";
function Fields({ c }: { c?: Category }) {
  return (
    <>
      <div className="two">
        <Field label="Category name">
          <input name="name" defaultValue={c?.name} required maxLength={120} />
        </Field>
        <Field label="Category slug">
          <input
            name="slug"
            defaultValue={c?.slug}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            required
            maxLength={100}
          />
        </Field>
      </div>
      {c && (
        <label className="check">
          <input type="checkbox" name="archived" defaultChecked={c.archived} />
          Archive category and hide its products from the storefront
        </label>
      )}
    </>
  );
}
export default async function Categories() {
  const user = await requirePerm("catalogue.read"),
    all = await call<List<Category>>("admin/categories"),
    edit = has(user, "catalogue.manage");
  return (
    <>
      <Heading eyebrow="Catalogue / Organisation" title="Categories">
        Organise products into browsable groups.
      </Heading>
      <div className="stack">
        {edit && (
          <section className="panel stack">
            <h2>New category</h2>
            <ActionForm action={saveCategory.bind(null, null)}>
              <Fields />
              <Submit>Create category</Submit>
            </ActionForm>
          </section>
        )}
        <section className="panel stack">
          <h2>Existing categories</h2>
          {!all.items.length && (
            <Empty title="No categories yet">
              Categories will appear here after creation.
            </Empty>
          )}
          {all.items.map((c) =>
            edit ? (
              <details key={c.id}>
                <summary>{c.name}</summary>
                <ActionForm action={saveCategory.bind(null, c.id)}>
                  <Fields c={c} />
                  <Submit secondary>Save category</Submit>
                </ActionForm>
              </details>
            ) : (
              <p key={c.id}>{c.name}</p>
            ),
          )}
        </section>
      </div>
    </>
  );
}

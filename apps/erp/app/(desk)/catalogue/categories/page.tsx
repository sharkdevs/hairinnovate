import Link from "next/link";
import { Empty, Field } from "@hair/ui";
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
    <div className="merch">
      <div className="merch-tools">
        <Link href="/catalogue">Back to catalogue</Link>
      </div>
      <header className="merch-title">
        <h1>Categories</h1>
        {edit && (
          <a href="#new-category" className="button secondary">
            New category
          </a>
        )}
      </header>
      <div className={edit ? "merch-categories" : undefined}>
        <section className="merch-section">
          <h2>Existing categories</h2>
          {!all.items.length && (
            <Empty title="No categories yet">
              Categories will appear here after creation.
            </Empty>
          )}
          <div>
            {all.items.map((c) => (
              <div className="merch-category" key={c.id}>
                {edit ? (
                  <details>
                    <summary>{c.name}</summary>
                    <ActionForm action={saveCategory.bind(null, c.id)}>
                      <Fields c={c} />
                      <Submit secondary>Save category</Submit>
                    </ActionForm>
                  </details>
                ) : (
                  <p>{c.name}</p>
                )}
                <span className="muted">{c.slug}</span>
                <span className="merch-status">
                  {c.archived ? "Archived" : "Active"}
                </span>
              </div>
            ))}
          </div>
        </section>
        {edit && (
          <section id="new-category" className="merch-section">
            <h2>New category</h2>
            <ActionForm action={saveCategory.bind(null, null)}>
              <Fields />
              <Submit>Create category</Submit>
            </ActionForm>
          </section>
        )}
      </div>
    </div>
  );
}

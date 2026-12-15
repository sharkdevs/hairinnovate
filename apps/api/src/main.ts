import { makeApp } from "./application";
async function main() {
  const app = await makeApp();
  app.enableShutdownHooks();
  await app.listen(
    Number(process.env.PORT ?? 4100),
    process.env.BIND_ADDRESS ?? "127.0.0.1",
  );
}
void main();

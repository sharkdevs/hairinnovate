import { operatorCommand, resolveOfflineIntent } from "./offline-provider";

async function main() {
  const { reference, status } = operatorCommand(
    process.env,
    process.argv.slice(2),
  );
  await resolveOfflineIntent("local", reference, status);
  console.log(
    `Offline callback accepted: ${reference} ${status}. Refresh order tracking. No money moved.`,
  );
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error && error.name === "Error"
      ? error.message
      : "Simulation could not complete. Check the local API and database, then refresh tracking.",
  );
  process.exitCode = 1;
});

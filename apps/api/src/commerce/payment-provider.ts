import { ForbiddenException } from "@nestjs/common";
import { validCallbackSignature, type TestCallback } from "./rules";
import { callbackSecret, missing, reference } from "./shared";

// The adapter supplies evidence only. Payment, order and stock writes stay in commerce.
export function paymentProvider(provider: string) {
  if (provider !== "test") throw missing();
  const secret = callbackSecret();
  return {
    method: "TEST",
    initiate: () => ({ provider, providerReference: reference(provider) }),
    verify(input: TestCallback, signature: string | undefined) {
      if (!validCallbackSignature(input, signature, secret))
        throw new ForbiddenException("Invalid provider signature");
    },
  };
}

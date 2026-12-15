"use client";

import { useState } from "react";
import { Field } from "@hair/ui";

export function IntakeFields({
  initialId,
  initialPhone,
}: {
  initialId: string;
  initialPhone: string;
}) {
  const [eventId, setId] = useState(initialId);
  const [phone, setPhone] = useState(initialPhone);
  const [text, setText] = useState("");
  return (
    <>
      <Field label="Synthetic phone number">
        <input
          type="tel"
          name="phone"
          required
          maxLength={35}
          autoComplete="off"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </Field>
      <Field label="Enquiry text">
        <textarea
          name="text"
          required
          rows={4}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <Field label="Test event ID">
        <input
          name="eventId"
          required
          maxLength={36}
          autoComplete="off"
          aria-describedby="event-help"
          value={eventId}
          onChange={(e) => setId(e.target.value)}
        />
      </Field>
      <small id="event-help">
        Retry with the same ID, phone and text to reopen the conversation
        without adding the message twice.
      </small>
    </>
  );
}

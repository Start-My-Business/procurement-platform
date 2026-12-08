import { describe, expect, it } from "vitest";
import { listOutbox, sendEmail } from "./index";
import { staffNewSupplierApplication, supplierApplicationReceived } from "./templates";

describe("email", () => {
  it("writes to the outbox when no provider is set up", async () => {
    const sent = await sendEmail(supplierApplicationReceived({ to: "sam@example.test", businessName: "Sample Studio" }));
    expect(sent.via).toBe("log");
    expect(listOutbox()[0]).toMatchObject({ to: "sam@example.test", subject: "We've received your supplier application" });
  });

  it("names the business and its services in the staff notice", () => {
    const e = staffNewSupplierApplication({ to: "team@example.test", businessName: "Sample Studio", email: "sam@example.test", categories: ["Logo design"] });
    expect(e.subject).toBe("New supplier application: Sample Studio");
    expect(e.text).toContain("Services: Logo design");
  });
});

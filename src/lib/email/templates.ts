// Email wording. Plain text, short sentences. Pure functions (see email.test.ts).
import type { Email } from "./index";

export function supplierApplicationReceived(p: { to: string; businessName: string }): Email {
  return {
    tag: "supplier-application-received",
    to: p.to,
    subject: "We've received your supplier application",
    text: [
      `Thanks for applying to join the Start My Business supplier panel as ${p.businessName}.`,
      "",
      "Our team will check your details. Once you're approved, you'll be able to receive requests for quotes from our customers.",
      "",
      "You can sign in at any time to see where your application is up to.",
      "",
      "Start My Business",
    ].join("\n"),
  };
}

export function staffNewSupplierApplication(p: { to: string; businessName: string; email: string; categories: string[] }): Email {
  return {
    tag: "staff-new-supplier-application",
    to: p.to,
    subject: `New supplier application: ${p.businessName}`,
    text: [
      `${p.businessName} (${p.email}) has applied to join the supplier panel.`,
      `Services: ${p.categories.length ? p.categories.join(", ") : "none chosen"}`,
      "",
      "Review it in the staff console under Suppliers.",
    ].join("\n"),
  };
}

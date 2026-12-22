// Stands in for the runtime's "cloudflare:email" module in the tests.
export class EmailMessage {
  constructor(public from: string, public to: string, public raw: string) {}
}

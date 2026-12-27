// The part of the email sample that runs in the browser (see lib/sample-export.ts).

/** The most emails one sample can hold. */
export const MAX_SAMPLE = 20;

export interface SampleEmail {
  id: string;
  subject: string;
  body: string;
}

/** The file the director downloads. */
export function sampleFile(emails: Pick<SampleEmail, "subject" | "body">[]): string {
  return emails
    .map((e, i) => `Email ${i + 1}\nSubject: ${e.subject.trim() || "(none)"}\n\n${e.body.trim()}\n`)
    .join("\n----------\n\n");
}

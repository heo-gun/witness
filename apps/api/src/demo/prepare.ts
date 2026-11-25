import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { PasswordService } from "../auth/password.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

const organizations = [
  { slug: "demo-student-council", name: "데모 학생회" },
  { slug: "demo-delegates", name: "데모 대표자회의" },
];
const accounts = [
  { label: "owner", name: "데모 기관 관리자", role: "owner", orgs: [0, 1] },
  { label: "issuer", name: "데모 회계 담당", role: "issuer", orgs: [0, 1] },
  { label: "signer1", name: "데모 학생회장", role: "signer", orgs: [0] },
  { label: "signer2", name: "데모 의장", role: "signer", orgs: [1] },
] as const;

async function main() {
  const [output, ...extra] = process.argv.slice(2);
  if (!output || extra.length)
    throw new Error("Usage: node dist/demo/prepare.js <new-private-file>");
  const db = new PrismaService();
  try {
    const passwords = new PasswordService();
    const prepared: Array<(typeof accounts)[number] & { password: string; passwordHash: string }> =
      [];
    for (const account of accounts) {
      const password = randomBytes(24).toString("base64url");
      prepared.push({ ...account, password, passwordHash: await passwords.hash(password) });
    }
    await db.$transaction(async (tx) => {
      const orgs = await Promise.all(
        organizations.map((data) =>
          tx.organization.create({ data, select: { id: true, slug: true, name: true } }),
        ),
      );
      const users: Record<string, { id: string; email: string; password: string }> = {};
      for (const { label, name, password, passwordHash, role, orgs: indices } of prepared) {
        const memberships = indices.map((index) => {
          const org = orgs[index];
          if (!org) throw new Error("Invalid demo membership");
          return { orgId: org.id, role };
        });
        const user = await tx.user.create({
          data: {
            email: `witness-${label}@demo.invalid`,
            name,
            passwordHash,
            emailVerifiedAt: new Date(),
            memberships: { create: memberships },
          },
          select: { id: true, email: true },
        });
        users[label] = { ...user, password };
      }
      // A file collision or write failure rolls back all account and membership inserts.
      await writeFile(output, JSON.stringify({ orgs, users }, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
    });
  } finally {
    await db.$disconnect();
  }
}

void main().then(
  () =>
    console.log(
      "Prepared two demo organizations and four accounts. Credentials are in the private file.",
    ),
  (error: unknown) => {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    console.error(
      code === "P2002"
        ? "Demo organization or account already exists."
        : code === "EEXIST"
          ? "The credentials file already exists."
          : "Demo setup failed. Check the database, build and new credentials file path.",
    );
    process.exitCode = 1;
  },
);

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { argv } from "node:process";

// Keep all PDF objects ASCII so character offsets are also byte offsets in the cross-reference table.
function budgetPdf(number, modified = false) {
  const team = number <= 5 ? "Student Council" : "Student Assembly";
  const amount = (100000 + 25000 * number + (modified ? 500 : 0)).toLocaleString("en-US");
  const stream = [
    "BT /F1 12 Tf 54 710 Td (WITNESS / DEMO) Tj",
    `0 -50 Td /F1 24 Tf (${team}) Tj`,
    `0 -42 Td /F1 16 Tf (Activity budget ${number}) Tj`,
    `0 -50 Td /F1 12 Tf (Requested amount: KRW ${amount}) Tj`,
    "0 -28 Td (Submitted for approval by the student representatives.) Tj ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 595 842] /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f "];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(pdf.length).padStart(10, "0")} 00000 n `);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  return (
    pdf +
    `xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
}

const directory = argv[2];
if (!directory) throw new Error("Usage: node demo/sample-files.mjs <new-output-directory>");
await mkdir(directory);
for (let number = 1; number <= 10; number++) {
  await writeFile(join(directory, `budget-${number}.pdf`), budgetPdf(number), "ascii");
}
await writeFile(join(directory, "budget-1-modified.pdf"), budgetPdf(1, true), "ascii");

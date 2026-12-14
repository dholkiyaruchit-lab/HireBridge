import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

function buildPdf(lines) {
  const stream = lines.length
    ? `BT /F1 12 Tf 72 720 Td ${lines
        .map((line, index) => `${index > 0 ? '0 -20 Td ' : ''}(${line.replace(/[()\\]/g, '\\$&')}) Tj`)
        .join(' ')} ET`
    : ''

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((body, index) => {
    offsets[index + 1] = Buffer.byteLength(pdf)
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })

  const xrefOffset = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return pdf
}

const outDir = join(process.cwd(), 'tests', 'fixtures', 'resumes')
writeFileSync(
  join(outDir, 'sample.pdf'),
  buildPdf([
    'Jane Fresher',
    'Skills: TypeScript, React, SQL, and Git.',
    'Projects: Built a job tracker with Electron and SQLite.',
    'Education: B.Tech Computer Science, 2026.'
  ])
)
writeFileSync(join(outDir, 'blank.pdf'), buildPdf([]))
console.log('pdf fixtures written')

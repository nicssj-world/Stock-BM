import { z } from 'zod'
import { requireSignatureOwner } from '@/lib/server/auth'
import { clearMySignature, getMySigner, saveMySignature } from '@/lib/server/vendor-evaluation'
import { readJson, respond } from '@/lib/server/route'

const putSchema = z.object({ signaturePng: z.string().max(400000) }).strict()

// The signed-in user's own saved signature, reused when they sign EQA
// documents, equipment work records, vendor evaluation reports and purchase orders. Only the
// owner can read or change it; the database validates the PNG.
export async function GET() {
  return respond(async () => {
    const signer = await getMySigner(await requireSignatureOwner())
    return { signature: signer.signature }
  })
}

export async function PUT(request: Request) {
  return respond(async () => {
    const body = await readJson(request, putSchema)
    await saveMySignature(body.signaturePng, await requireSignatureOwner())
    return { ok: true }
  })
}

export async function DELETE() {
  return respond(async () => {
    await clearMySignature(await requireSignatureOwner())
    return { ok: true }
  })
}

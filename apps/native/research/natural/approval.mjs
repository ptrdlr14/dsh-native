import { createHash } from 'node:crypto'
import { z } from 'zod'

export const text = z.string().trim().min(1).max(300)
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function confirmed(record, confirmation) {
  if (!confirmation || digest(record) !== confirmation)
    throw Error('Review the saved proposal and confirm its exact digest')
  if (record.plan.ask.length || record.checks.length !== record.plan.links.length || record.failedReview)
    throw Error('Unresolved or incomplete proposal')
}

export function approved(record, confirmation) {
  confirmed(record, confirmation)
  const { checks, plan } = record
  if (
    !plan.links.every((_, i) =>
      checks.some(
        c =>
          c.id === 'R' + (i + 1) &&
          (c.pass === true || (c.pass === false && text.safeParse(record.answers?.[c.id]).success)),
      ),
    )
  )
    throw Error('Unresolved proposal')
}

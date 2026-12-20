import { rank, suit, SUIT } from '../lib/cards'

type P = {
  c?: string
  sel?: boolean
  onClick?: () => void
  back?: boolean
  small?: boolean
  zero?: boolean
}

export default function Card({
  c,
  sel,
  onClick,
  back,
  small,
  zero,
}: P) {
  const cls = `card${small ? ' small' : ''}${onClick ? ' live' : ''}`

  if (back || !c) {
    return <div className={`${cls} back`} onClick={onClick} />
  }

  const red = suit(c) === 'H' || suit(c) === 'D'
  const s = SUIT[suit(c)]
  const suitName = suit(c) === 'H' ? 'hearts'
    : suit(c) === 'D' ? 'diamonds'
      : suit(c) === 'C' ? 'clubs' : 'spades'
  const face = (
    <>
      {zero && <i className="zero" aria-label="zero points">0</i>}
      <span className="corner" aria-hidden="true">
        {rank(c)}<br />{s}
      </span>
      <span className="pip" aria-hidden="true">{s}</span>
      <span className="corner br" aria-hidden="true">
        {rank(c)}<br />{s}
      </span>
    </>
  )

  const faceClass = `${cls}${red ? ' red' : ''}${sel ? ' sel' : ''}`
  if (onClick) {
    return (
      <button
        type="button"
        className={faceClass}
        onClick={onClick}
        aria-label={`${rank(c)} of ${suitName}${zero ? ', worth zero points' : ''}`}
        aria-pressed={!!sel}
      >
        {face}
      </button>
    )
  }
  return <div className={faceClass}>{face}</div>
}

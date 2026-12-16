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

  return (
    <div className={`${cls}${red ? ' red' : ''}${sel ? ' sel' : ''}`} onClick={onClick}>
      {zero && <i className="zero">0</i>}

      <span className="corner">
        {rank(c)}<br />{s}
      </span>

      <span className="pip">{s}</span>

      <span className="corner br">
        {rank(c)}<br />{s}
      </span>
    </div>
  )
}

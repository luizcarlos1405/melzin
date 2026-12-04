// The card's props, in a file of their own: the analyzer reads only the view's file.
export interface CardProps {
  /** The card's title. */
  title: string
  tone?: 'plain' | 'loud'
  onopen?: () => void
}

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Der Beitrag hat bereits eine H1. Weitere Überschriften beginnen bei H2. */
export default function MarkdownDisplay({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: ({ children }) => <h2>{children}</h2>,
      }}
    >
      {content}
    </ReactMarkdown>
  )
}

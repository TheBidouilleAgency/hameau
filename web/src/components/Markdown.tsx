import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { isLocalUrl } from "../urls.ts";
import { useUploadUrl } from "../lib.ts";

const UPLOAD = "/api/upload/";

/** An attachment needs the session header: fetched, then shown from a blob: URL. Other local images load as they are. */
function LocalImage({ src, alt, title }: { src: string; alt: string; title?: string }) {
  let upload: string | null = null;
  try {
    upload = src.startsWith(UPLOAD) ? decodeURIComponent(src.slice(UPLOAD.length)) : null;
  } catch {
    upload = ""; // badly encoded: shown as text, never fetched
  }
  const fetched = useUploadUrl(upload);
  const url = upload ? fetched : src;
  return url ? <img src={url} alt={alt} title={title} loading="lazy" /> : <span title={title}>🖼 {alt}</span>;
}

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  // An image from elsewhere would be fetched as soon as the message shows: an agent that read a
  // hostile page could write one whose address carries data out. Only this server's images load;
  // the others become a link the user may follow.
  img: ({ node: _node, src, alt, title }) =>
    typeof src === "string" && isLocalUrl(src) ? (
      <LocalImage src={src.trim()} alt={alt ?? ""} title={title} />
    ) : (
      <a href={typeof src === "string" ? src : undefined} title={title} target="_blank" rel="noopener noreferrer">
        🖼 {alt || src}
      </a>
    ),
  table: ({ node: _node, ...props }) => (
    <div className="md-table">
      <table {...props} />
    </div>
  ),
};

/** Agent markdown (GFM: tables, lists, code). Raw HTML is not rendered. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});

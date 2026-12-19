import { CopyButton } from "@/components/CopyButton";

/** A code sample with a copy button. The copy button announces "Copied" politely. */
export function CodeBlock({ code, label = "code" }: { code: string; label?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <CopyButton text={code} label={label} />
      </div>
      <pre className="overflow-x-auto rounded-md bg-surface p-4 font-mono text-sm">
        <code>{code}</code>
      </pre>
    </div>
  );
}

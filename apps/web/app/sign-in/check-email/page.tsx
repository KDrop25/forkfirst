export default function CheckEmailPage() {
  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-4">
      <h1 className="text-2xl">Check your inbox</h1>
      <p>We sent a sign-in link. It expires in 15 minutes and works once.</p>
      <p className="text-sm text-muted">Nothing arrived? Check spam, then go back and try again.</p>
      <a href="/sign-in" className="text-accent underline-offset-4 hover:underline">
        Use a different email
      </a>
    </div>
  );
}

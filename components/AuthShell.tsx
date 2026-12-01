export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-4 py-12">
      <header className="mb-10 text-center">
        <h1 className="text-4xl font-medium tracking-tight text-ink">행간</h1>
        <p className="mt-2 text-base text-ink/70">읽은 만큼만 보이는 함께 읽기</p>
      </header>
      {children}
    </main>
  );
}

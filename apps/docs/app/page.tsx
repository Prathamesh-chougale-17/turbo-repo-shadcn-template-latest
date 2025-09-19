import { Button } from "@repo/ui/components/button";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-24">
      <div className="mb-2 flex w-full max-w-5xl flex-col items-center justify-center">
        {/* <Image
          loader={myLoader}
          src="logo.png"
          alt="Logo"
          width={180}
          height={37}
          priority
        /> */}
        <div className="mt-12 flex w-full flex-col items-center gap-2">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tighter sm:text-5xl md:text-6xl">
            Welcome to{" "}
            <span className="text-primary dark:text-primary/80">Tubo</span>
          </h1>
          <p className="mt-6 text-lg text-muted-foreground sm:text-xl">
            The modern monorepo starter kit for ambitious teams.
          </p>
          <Button
            variant="link"
            size="lg"
            className="mt-6"
          >
            Go to Documentation
          </Button>
        </div>
      </div>
    </main>
  );
}
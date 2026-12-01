"use client";

export default function Dashboard() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("access_token")
      : null;

  return (
    <main className="p-10">
      <h1 className="text-4xl font-bold mb-6">
        Dashboard
      </h1>

      <p>
        Willkommen zurück, dev@maxkuerz.ch 🚀
      </p>

      <div className="mt-6">
        <h2 className="font-bold">
          JWT Token
        </h2>

        <p className="break-all text-sm">
          {token}
        </p>
      </div>
    </main>
  );
}
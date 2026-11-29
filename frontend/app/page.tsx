"use client";

import { useState } from "react";

export default function Home() {
  const [message, setMessage] = useState("");

  async function testBackend() {
    const response = await fetch(
      "http://localhost:8000/"
    );

    const data = await response.json();

    setMessage(
      `${data.app} - ${data.status}`
    );
  }

  return (
    <main className="p-10">
      <h1 className="text-4xl font-bold mb-6">
        BudgetAI
      </h1>

      <button
        onClick={testBackend}
        className="bg-blue-500 text-white px-4 py-2 rounded"
      >
        Backend testen
      </button>

      <p className="mt-6">
        {message}
      </p>
    </main>
  );
}
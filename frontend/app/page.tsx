"use client";

import { useState } from "react";
import { getApiBase } from "./receipt-data";

export default function Home() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [result, setResult] = useState("");

  async function login() {
    try {
      const response = await fetch(
        `${getApiBase()}/users/login?email=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`,
        {
          method: "POST",
        }
      );

      const data = await response.json();

      if (data.access_token) {
        localStorage.setItem(
          "access_token",
          data.access_token
        );

        window.location.href = "/dashboard";
      } else {
        setResult("❌ Login fehlgeschlagen");
      }
    } catch (error) {
      setResult("❌ Backend nicht erreichbar");
    }
  }

  return (
    <main className="p-10">
      <h1 className="text-4xl font-bold mb-8">
        BudgetAI Login
      </h1>

      <div className="flex flex-col gap-4 max-w-md">
        <input
          type="email"
          placeholder="E-Mail"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="border p-3 rounded"
        />

        <input
          type="password"
          placeholder="Passwort"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="border p-3 rounded"
        />

        <button
          onClick={login}
          className="bg-blue-500 text-white p-3 rounded"
        >
          Login
        </button>

        <p>{result}</p>
      </div>
    </main>
  );
}

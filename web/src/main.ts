void fetch("/api/v1/billing/checkout")
  .then((r) => r.json())
  .then((j: { checkout_url?: string }) => {
    if (j.checkout_url) {
      const nav = document.querySelector(".nav");
      const a = document.createElement("a");
      a.href = j.checkout_url;
      a.className = "btn ghost";
      a.textContent = "Upgrade (Stripe)";
      a.target = "_blank";
      a.rel = "noopener";
      nav?.appendChild(a);
    }
  })
  .catch(() => {
    /* optional marketing CTA */
  });

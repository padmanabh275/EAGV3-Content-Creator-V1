const $ = (id: string) => document.getElementById(id)!;

function showErr(text: string) {
  const el = $("err") as HTMLParagraphElement;
  el.hidden = false;
  el.textContent = text;
}

$("load").addEventListener("click", async () => {
  const token = ($("token") as HTMLInputElement).value.trim();
  ($("err") as HTMLParagraphElement).hidden = true;
  const body = $("body");
  body.replaceChildren();

  if (!token) {
    showErr("Enter the bearer token from your extension options.");
    return;
  }

  const trendingPanel = $("trending-panel") as HTMLElement;
  const trendingList = $("trending-list");

  try {
    const [resEvents, resTrend] = await Promise.all([
      fetch("/api/v1/analytics/events?limit=100", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch("/api/v1/analytics/trending-hashtags?limit=500&top=30", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    const text = await resEvents.text();
    if (!resEvents.ok) {
      showErr(text || `Error ${resEvents.status}`);
      trendingPanel.hidden = true;
      return;
    }

    if (resTrend.ok) {
      const trendData = (await resTrend.json()) as {
        trending?: { tag: string; count: number }[];
      };
      trendingList.replaceChildren();
      const items = trendData.trending ?? [];
      if (items.length) {
        trendingPanel.hidden = false;
        for (const row of items) {
          const li = document.createElement("li");
          const label = row.tag.startsWith("#") ? row.tag : `#${row.tag}`;
          li.textContent = `${label} (${row.count}×)`;
          trendingList.appendChild(li);
        }
      } else {
        trendingPanel.hidden = true;
      }
    } else {
      trendingPanel.hidden = true;
    }

    const data = JSON.parse(text) as {
      events: {
        ts: number;
        title: string;
        url: string;
        hashtag_count: number;
        keyword_count: number;
      }[];
    };
    for (const ev of data.events ?? []) {
      const tr = document.createElement("tr");
      const t = new Date(ev.ts * 1000).toLocaleString();
      tr.appendChild(td(t));
      tr.appendChild(td(ev.title));
      const urlTd = td(ev.url);
      urlTd.className = "url";
      tr.appendChild(urlTd);
      tr.appendChild(td(String(ev.hashtag_count)));
      tr.appendChild(td(String(ev.keyword_count)));
      body.appendChild(tr);
    }
    if (!data.events?.length) {
      showErr("No events yet — run an analysis through the extension with the backend enabled.");
    }
  } catch (e) {
    showErr(e instanceof Error ? e.message : String(e));
  }
});

function td(text: string): HTMLTableCellElement {
  const el = document.createElement("td");
  el.textContent = text;
  return el;
}

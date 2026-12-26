import { useEffect, useRef, useState, type FormEvent } from "react";
import { db, verify, type Order } from "./api";
import type { T } from "./ui";

type Message = {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  created_at: string;
};

export function DriverChat({ order, t }: { order: Order; t: T }) {
  const [thread, setThread] = useState<string>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const pending = useRef<{ body: string; id: string } | undefined>(undefined);
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    let mounted = true;
    let timer: number;
    let threadId: string | undefined;
    let newest: string | undefined;
    let busy = false;
    async function read() {
      if (!mounted || busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        if (!threadId) {
          await verify(order.customer_id);
          if (!mounted) return;
          const { data } = await db
            .rpc("open_customer_driver_order_chat", { p_order_id: order.id })
            .throwOnError();
          if (typeof data !== "string" || !data) throw Error("Invalid chat");
          threadId = data;
          if (mounted) setThread(threadId);
        }
        if (!mounted) return;
        const { data } = await db
          .from("customer_driver_chat_messages")
          .select("id,thread_id,sender_id,body,created_at")
          .eq("thread_id", threadId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(300)
          .throwOnError();
        if (data.some((row) => row.thread_id !== threadId))
          throw Error("Chat ownership mismatch");
        if (mounted) {
          setMessages(data.reverse());
          setFailed(false);
          const latest = data.at(-1)?.id;
          if (latest && latest !== newest) {
            newest = latest;
            await db.rpc("mark_customer_driver_chat_read", {
              p_thread_id: threadId,
            });
          }
        }
      } catch {
        if (mounted) {
          setMessages([]);
          setFailed(true);
        }
      } finally {
        busy = false;
        if (mounted) timer = window.setTimeout(read, 10000);
      }
    }
    refresh.current = () => void read();
    void read();
    return () => {
      mounted = false;
      clearTimeout(timer);
      refresh.current = () => {};
    };
  }, [order.id, order.customer_id, attempt]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!thread || !body || sending || failed) return;
    if (pending.current?.body !== body)
      pending.current = { body, id: crypto.randomUUID() };
    setSending(true);
    try {
      await verify(order.customer_id);
      await db
        .rpc("send_customer_driver_chat_message", {
          p_thread_id: thread,
          p_body: body,
          p_client_message_id: pending.current.id,
        })
        .throwOnError();
      pending.current = undefined;
      setDraft("");
      refresh.current();
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      className="driver-chat stack"
      aria-label={t("Driver chat", "Haasawa konkolaachisaa", "የሹፌር ውይይት")}
    >
      {failed && (
        <div className="row" role="status">
          {t(
            "Chat request failed.",
            "Haasawni hin milkoofne.",
            "የውይይት ጥያቄ አልተሳካም።",
          )}
          <button
            className="muted"
            onClick={() => {
              setThread(undefined);
              setFailed(false);
              retry((value) => value + 1);
            }}
          >
            {t("Retry", "Irra deebiʼi", "ደግመው ይሞክሩ")}
          </button>
        </div>
      )}
      {!failed && !thread && <progress />}
      {thread && !failed && (
        <>
          <div className="chat-messages" role="log" aria-live="polite">
            {messages.length ? (
              messages.map((message) => (
                <article
                  key={message.id}
                  className={
                    message.sender_id === order.customer_id ? "sent" : undefined
                  }
                >
                  <small>
                    {message.sender_id === order.customer_id
                      ? t("You", "Ati", "እርስዎ")
                      : t("Driver", "Konkolaachisaa", "ሹፌር")}{" "}
                    ·{" "}
                    {new Date(message.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                  <p>{message.body}</p>
                </article>
              ))
            ) : (
              <p>{t("No messages yet.", "Ergaan hin jiru.", "መልእክት የለም።")}</p>
            )}
          </div>
          <form className="row" onSubmit={send}>
            <input
              aria-label={t("Message", "Ergaa", "መልእክት")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={4000}
              disabled={sending}
            />
            <button disabled={sending || !draft.trim()}>
              {t("Send", "Ergi", "ላክ")}
            </button>
          </form>
        </>
      )}
    </section>
  );
}

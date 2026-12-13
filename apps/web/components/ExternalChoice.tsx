import styles from "./Onboarding.module.css";

// No drafts, URL parameters or persisted browser settings carry this choice.
export function ExternalChoice({
  checked,
  change,
}: {
  checked: boolean;
  change: (enabled: boolean) => void;
}) {
  return (
    <label className={styles.check}>
      <input
        type="checkbox"
        name="external"
        checked={checked}
        onChange={(e) => change(e.target.checked)}
      />
      <span>
        Разрешаю передать вымышленные ответы в{" "}
        <a href="/legal/transfer" target="_blank" rel="noreferrer">
          DeepSeek
        </a>{" "}
        для этого разбора. Без отметки ALTER составит сценарий самостоятельно.
      </span>
    </label>
  );
}

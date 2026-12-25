import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { getApi, messageOf } from "../api";
import {
  Button,
  Card,
  ChoiceCards,
  Dialog,
  NumberField,
  Notice,
  ProgressBar,
  TermTip,
} from "../components";
import {
  choose,
  describe,
  fieldsOf,
  fill,
  isComplete,
  type Replies,
  type Reply,
  resolve,
  suggested,
} from "./answers";
import { CUSTOM_RAIN, getQuestion, getScenario, type Question, type Scenario } from "./content";
import { finish, type Outcome, type Problem } from "./finish";
import { optionPicture, Picture } from "./Picture";
import styles from "./Wizard.module.css";

export interface WizardProps {
  /** content/scenarios.json 的 id。 */
  scenarioId: string;
  onExit(): void;
  onDone(outcome: Outcome): void;
}

const REVIEW = "review";

export function Wizard({ scenarioId, onExit, onDone }: WizardProps) {
  const scenario = getScenario(scenarioId);
  const [replies, setReplies] = useState<Replies>({});
  const [step, setStep] = useState<string>(scenario.questions[0]!);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [leaving, setLeaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const answers = useMemo(() => resolve(scenario, replies), [scenario, replies]);

  const at = scenario.questions.indexOf(step);
  const question = step === REVIEW ? null : getQuestion(scenario, step);

  // 換題時把焦點移到題目，鍵盤和螢幕報讀器才會從這裡繼續
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [step]);

  const go = (target: string) => {
    setProblems([]);
    setStep(target);
  };
  const answered = (id: string, now: Replies) => isComplete(getQuestion(scenario, id), now[id]);
  /** 進階設定改完，或題目都答完了，就回到確認頁。 */
  const following = (now: Replies) => {
    if (at < 0 || scenario.questions.every((id) => answered(id, now))) return REVIEW;
    return scenario.questions[at + 1] ?? scenario.questions.find((id) => !answered(id, now))!;
  };
  const save = (id: string, reply: Reply) => {
    const now = { ...replies, [id]: reply };
    setReplies(now);
    return now;
  };
  const back = () => {
    if (step === REVIEW) go(scenario.questions.at(-1)!);
    else if (at < 0) go(REVIEW);
    else if (at > 0) go(scenario.questions[at - 1]!);
    else leave();
  };
  const leave = () => (Object.keys(replies).length ? setLeaving(true) : onExit());

  const caption = question
    ? describe(question, isComplete(question, replies[step]) ? replies[step] : suggested(question))
    : scenario.title;

  return (
    <div className={styles.wizard}>
      <div className={styles.top}>
        <Button variant="text" icon="close" onClick={leave}>
          離開問答
        </Button>
        <p className={styles.scenario}>{scenario.title}</p>
        <div className={styles.progress}>
          <span>
            {question ? (at < 0 ? "進階設定" : `第 ${at + 1} 題，共 ${scenario.questions.length} 題`) : "最後確認"}
          </span>
          <ProgressBar
            label="問答進度"
            value={
              scenario.questions.filter((id) => answered(id, replies)).length / scenario.questions.length
            }
          />
        </div>
      </div>

      <div className={styles.main}>
        <Card className={styles.ask}>
          {question ? (
            <Ask
              // 換題時重新建立輸入框，不沿用上一題打到一半的字
              key={question.id}
              question={question}
              reply={replies[question.id]}
              heading={heading}
              isLast={at >= 0 && following(replies) === REVIEW}
              onChange={(reply) => save(question.id, reply)}
              onNext={() => go(following(replies))}
              onUnknown={() => go(following(save(question.id, suggested(question))))}
              onBack={back}
            />
          ) : (
            <Review
              scenario={scenario}
              replies={replies}
              problems={problems}
              heading={heading}
              onGo={go}
              onBack={back}
              onProblems={setProblems}
              onDone={onDone}
            />
          )}
        </Card>
        <Card className={styles.view}>
          <Picture
            scenarioId={scenario.id}
            answers={answers}
            questionId={question?.id ?? null}
            caption={caption}
          />
        </Card>
      </div>

      {question && (
        <nav aria-label="所有題目">
          <ol className={styles.steps}>
            {scenario.questions.map((id, k) => {
              const each = getQuestion(scenario, id);
              const reply = replies[id];
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={styles.step}
                    aria-current={id === step ? "step" : undefined}
                    onClick={() => go(id)}
                  >
                    <span className={answered(id, replies) ? styles.numberDone : styles.number}>{k + 1}</span>
                    <span className={styles.stepName}>{each.question}</span>
                    <span className={styles.stepValue}>
                      {isComplete(each, reply) ? describe(each, reply) : "還沒回答"}
                      {reply?.assumed && <Assumed />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      )}

      {leaving && (
        <Dialog
          title="要離開問答嗎？"
          onClose={() => setLeaving(false)}
          actions={
            <>
              <Button onClick={() => setLeaving(false)}>繼續回答</Button>
              <Button variant="danger" onClick={onExit}>
                離開
              </Button>
            </>
          }
        >
          <p>已經回答的內容不會留下來。</p>
        </Dialog>
      )}
    </div>
  );
}

const Assumed = () => <span className={styles.assumed}>假設</span>;

interface AskProps {
  question: Question;
  reply: Reply | undefined;
  heading: React.Ref<HTMLHeadingElement>;
  isLast: boolean;
  onChange(reply: Reply): void;
  onNext(): void;
  onUnknown(): void;
  onBack(): void;
}

function Ask({ question, reply, heading, isLast, onChange, onNext, onUnknown, onBack }: AskProps) {
  const complete = isComplete(question, reply);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (complete) onNext();
  };
  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.title}>
        <h1 ref={heading} tabIndex={-1}>
          {question.question}
        </h1>
        {question.terms.length > 0 && (
          <p className={styles.terms}>
            專業名稱：
            {question.terms.map((id) => (
              <TermTip key={id} id={id} />
            ))}
          </p>
        )}
      </div>
      <p>{question.help}</p>

      {question.kind === "choice" && (
        <ChoiceCards
          label={question.question}
          value={reply?.option ?? null}
          minWidth={question.id === "bed_material" ? 180 : undefined}
          options={question.options.map((option) => ({
            value: option.id,
            label: option.label,
            description: option.description,
            picture: optionPicture(question.id, option.values),
            tag: option.id === question.default ? "建議" : undefined,
          }))}
          onChange={(id) => onChange(choose(question.options.find((o) => o.id === id)!))}
        />
      )}
      {fieldsOf(question, reply).map((field) => (
        <NumberField
          // 換選項時，同名的欄位也要換成新的建議值
          key={`${reply?.option}/${field.key}`}
          label={field.label}
          unit={field.unit}
          min={field.min}
          max={field.max}
          integer={field.key === "count"}
          value={reply?.numbers[field.key] ?? null}
          assumed={reply?.assumed}
          help={`可填 ${field.min} 到 ${field.max}`}
          onChange={(value) => onChange(fill(reply, field.key, value))}
        />
      ))}
      {reply?.option === CUSTOM_RAIN && (
        <p className={styles.hint}>有逐時雨量的 CSV 檔時，可以等模型畫好後，在畫布上匯入。</p>
      )}

      <div className={styles.unknown}>
        <Button icon="help" onClick={onUnknown}>
          我不知道
        </Button>
        <span className={styles.hint}>
          先用建議值「{describe(question, suggested(question))}」，結果頁會標成假設。
        </span>
      </div>

      <div className={styles.actions}>
        <Button variant="text" icon="back" onClick={onBack}>
          上一步
        </Button>
        <Button type="submit" variant="filled" disabled={!complete}>
          {isLast ? "確認答案" : "下一題"}
        </Button>
      </div>
    </form>
  );
}

interface ReviewProps {
  scenario: Scenario;
  replies: Replies;
  problems: Problem[];
  heading: React.Ref<HTMLHeadingElement>;
  onGo(questionId: string): void;
  onBack(): void;
  onProblems(problems: Problem[]): void;
  onDone(outcome: Outcome): void;
}

function Review(props: ReviewProps) {
  const { scenario, replies, problems, heading, onGo, onBack, onProblems, onDone } = props;
  const [progress, setProgress] = useState<number | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const build = async () => {
    onProblems([]);
    setProgress(0);
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      const api = await getApi();
      timer = setInterval(() => {
        api.run_progress().then(
          (value) => alive.current && setProgress((now) => (now === null ? null : value)),
          () => {},
        );
      }, 300);
      const result = await finish(scenario, replies, api);
      if (!alive.current) return;
      if (result.kind === "done") return onDone(result.outcome);
      if (result.kind === "problems") onProblems(result.problems);
    } catch (error) {
      if (alive.current) {
        onProblems([{ message: messageOf(error), fix: null, questionId: null }]);
      }
    } finally {
      clearInterval(timer);
      if (alive.current) setProgress(null);
    }
  };

  const row = (id: string) => {
    const question = getQuestion(scenario, id);
    const given = replies[id];
    const reply = isComplete(question, given) ? given : suggested(question);
    return (
      <li key={id}>
        <button type="button" className={styles.row} onClick={() => onGo(id)}>
          <span className={styles.rowName}>{question.question}</span>
          <span className={styles.rowValue}>
            {describe(question, reply)}
            {reply.assumed && <Assumed />}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className={styles.form}>
      <div className={styles.title}>
        <h1 ref={heading} tabIndex={-1}>
          答完了，確認一下
        </h1>
        <p className={styles.hint}>點任何一項就能回去改。</p>
      </div>
      {problems.map((problem) => (
        <Notice
          key={problem.message}
          tone="danger"
          title={problem.message}
          action={
            problem.questionId && (
              <Button size="small" onClick={() => onGo(problem.questionId!)}>
                去改這題
              </Button>
            )
          }
        >
          {problem.fix && <p>{problem.fix}</p>}
        </Notice>
      ))}
      <ul className={styles.list}>{scenario.questions.map(row)}</ul>
      {scenario.advanced.length > 0 && (
        <details className={styles.advanced}>
          <summary>進階設定</summary>
          <p className={styles.hint}>這些通常不太影響結果，所以先用建議值。</p>
          <ul className={styles.list}>{scenario.advanced.map(row)}</ul>
        </details>
      )}
      {scenario.notice && <Notice title="先知道一件事">{scenario.notice}</Notice>}
      <div className={styles.actions}>
        <Button variant="text" icon="back" onClick={onBack}>
          上一步
        </Button>
        <Button variant="filled" disabled={progress !== null} onClick={build}>
          畫出我的模型
        </Button>
      </div>
      {progress !== null && scenario.id === "pond" && (
        <Dialog
          title="正在計算池子要多大"
          actions={<Button onClick={() => getApi().then((api) => api.cancel_run())}>取消</Button>}
        >
          <ProgressBar label="計算進度" value={progress} />
        </Dialog>
      )}
    </div>
  );
}

// The rows the settings are made of.
import { type JSX, signal, Text, View } from "nsh";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, Input, Select, Switch } from "tyray-nsh-ui";

/** Some settings under one title. */
export function Section(props: { title: string; note?: string; children?: JSX.Element }) {
  return (
    <View class="gap-4">
      <View class="gap-1">
        <Text role="header" class="text-base font-semibold text-foreground">
          {props.title}
        </Text>
        <If when={props.note}>
          <Text class="text-sm text-muted-foreground">{props.note}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

/** What a setting is, its control at the end of the row. */
export function Setting(props: { label: string; note?: string; error?: string; children?: JSX.Element }) {
  return (
    <Field orientation="horizontal" invalid={!!props.error}>
      <FieldContent>
        <FieldLabel>{props.label}</FieldLabel>
        <If when={props.note}>
          <FieldDescription class="text-xs">{props.note}</FieldDescription>
        </If>
        <FieldError>{props.error ?? ""}</FieldError>
      </FieldContent>
      {props.children}
    </Field>
  );
}

export function SwitchSetting(props: { label: string; note?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Setting label={props.label} note={props.note}>
      <Switch checked={props.checked} onChange={({ checked }) => props.onChange(checked)} />
    </Setting>
  );
}

export type Option = { id: string; label: string };
export const plainOptions = (values: string[]): Option[] => values.map((v) => ({ id: v, label: v }));

export function SelectSetting(props: { label: string; note?: string; value: string; options: Option[]; onChange: (id: string) => void }) {
  return (
    <Setting label={props.label} note={props.note}>
      <Select
        class="w-52"
        items={props.options.map((o) => ({ value: o.id, title: o.label }))}
        value={props.value}
        onChange={({ value }) => value && props.onChange(value)}
      />
    </Setting>
  );
}

/** A whole number within its limits; what is typed counts once it is one. */
export function NumberSetting(props: { label: string; note?: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const text = signal(String(props.value));
  const valid = () => /^\d+$/.test(text()) && Number(text()) >= props.min && Number(text()) <= props.max;
  return (
    <Setting label={props.label} note={props.note} error={valid() ? "" : `请填 ${props.min} 到 ${props.max} 之间的整数`}>
      <Input
        class="w-28"
        value={text()}
        onChange={({ value }) => {
          text.set(value);
          if (valid()) props.onChange(Number(value));
        }}
        onBlur={() => text.set(String(props.value))}
      />
    </Setting>
  );
}

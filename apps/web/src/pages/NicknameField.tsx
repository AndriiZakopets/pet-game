// The nickname field shared by the home page and the invite page (security-privacy.md →
// Anonymous access 3: the same normalization and limit as the server).
import { FieldError, Input, Label, Text, TextField } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import { NICKNAME_MAX_LENGTH } from "@pet-game/room-core";

export function NicknameField(props: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly invalid: boolean;
}) {
  return (
    <TextField
      className="field"
      name="nickname"
      autoComplete="nickname"
      value={props.value}
      onChange={props.onChange}
      isInvalid={props.invalid}
      validationBehavior="aria"
    >
      <Label>
        <FormattedMessage id="platform.play.nickname" />
      </Label>
      <Input maxLength={NICKNAME_MAX_LENGTH * 2} />
      <Text slot="description">
        <FormattedMessage id="platform.play.nicknameHint" values={{ max: NICKNAME_MAX_LENGTH }} />
      </Text>
      <FieldError>
        <FormattedMessage id="platform.play.nicknameInvalid" values={{ max: NICKNAME_MAX_LENGTH }} />
      </FieldError>
    </TextField>
  );
}

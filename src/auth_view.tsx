import * as Auth from "auth";
import * as App from "kryon/app_context";
import * as NativeBox from "kryon/box";
import * as NativeButton from "kryon/button";
import * as NativeScroll from "kryon/scroll";
import * as NativeText from "kryon/text";
import * as NativeField from "kryon/text_field";
import { ButtonEmphasis, ButtonTone } from "kryon/control_props";
import { Rectangle } from "kryon/geometry";
import { Color } from "kryon/drawing_props";
import { Session } from "kryon/session";
import { TextAlign } from "kryon/text_align";
import { End } from "kryon/tree";
import { TextUntilNul } from "std/text_buffer";
import * as Edit from "mingcute/mingcute_regular_edit_2";

interface BoxProps { session: Session; props: NativeBox.Props; }
interface ButtonProps { session: Session; props: NativeButton.Props; }
interface ScrollProps { session: Session; props: NativeScroll.Props; }
interface TextProps { session: Session; props: NativeText.Props; }
interface TextFieldProps { session: Session; props: NativeField.Props; }

function Box(widget: BoxProps): void { NativeBox.Draw(widget.session, widget.props); }
function Button(widget: ButtonProps): boolean { return NativeButton.Draw(widget.session, widget.props) !== s32(0); }
function Scroll(widget: ScrollProps): NativeScroll.ScrollResult { return NativeScroll.Draw(widget.session, widget.props); }
function Text(widget: TextProps): void { NativeText.Draw(widget.session, widget.props); }
function TextField(widget: TextFieldProps): NativeField.Result { return NativeField.Draw(widget.session, widget.props); }

function Rect(x: float32, y: float32, width: float32, height: float32): Rectangle {
    return {x: x, y: y, width: width, height: height};
}

interface LabelProps {
    session: Session;
    id: u64;
    value: string;
    bounds: Rectangle;
    size: s32;
}

function Label(label: LabelProps): void {
    <Text session={label.session} props={{key: label.id, text: label.value, bounds: label.bounds,
        size: label.size, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
}

interface ActionProps {
    session: Session;
    id: s32;
    label: string;
    bounds: Rectangle;
    accent: boolean;
}

function Action(action: ActionProps): boolean {
    return <Button session={action.session} props={{key: u64(action.id), id: action.id,
        bounds: action.bounds, label: action.label,
        tone: action.accent ? ButtonTone.ButtonToneAccent : ButtonTone.ButtonToneNeutral,
        emphasis: action.accent ? ButtonEmphasis.ButtonEmphasisFilled : ButtonEmphasis.ButtonEmphasisSoft}}/>;
}

interface FieldProps {
    session: Session;
    id: s32;
    label: string;
    placeholder: string;
    buffer: u8[];
    bounds: Rectangle;
    secure: boolean;
}

function Field(field: FieldProps): void {
    const state = Auth.fields[field.id];
    // Clear the copy after the hosted field result no longer borrows it.
    const snapshot: Auth.FieldSnapshot = {};
    Auth.SnapshotField(field.buffer, snapshot.bytes[:]);
    {
        const id = s32(500) + field.id;
        const capacity = s32(field.buffer.count) - s32(1);
        const props: NativeField.Props = {
            key: u64(id), focus_id: id, bounds: field.bounds, label: field.label,
            placeholder: field.placeholder, value: TextUntilNul(snapshot.bytes[:]),
            cursor: state.cursor, anchor: state.anchor, scroll_x: state.scroll_x,
            focused: Auth.focused === field.id, max_bytes: capacity, max_codepoints: capacity,
            secure: field.secure
        };
        if (field.secure && field.buffer[s32(0)] !== u8(0)) {
            props.display_value = "••••••••";
        }
        if (props.focused) {
            props.input = App.AppFieldInput();
        }
        const result = <TextField session={field.session} props={props}/>;
        Auth.ApplyFieldResult(field.id, field.buffer, result);
    }
    Auth.Clear(snapshot.bytes[:]);
}

// The entire card copies the current code, with the edit target overlaid last.
export function DrawRow(session: Session, index: s32, x: float32, y: float32, inner: float32, row: float32): void {
    const account = &Auth.accounts[index];
    const now = App.AppNow();
    const period = float64(account.period);
    const step = s64(now) / s64(account.period);
    const fraction = float32((period - (now - float64(step) * period)) / period);
    const dark: Color = {r: u8(28), g: u8(28), b: u8(28), a: u8(255)};
    const light: Color = {r: u8(242), g: u8(240), b: u8(245), a: u8(255)};
    const purple: Color = {r: u8(159), g: u8(53), b: u8(232), a: u8(255)};
    const orange: Color = {r: u8(238), g: u8(145), b: u8(48), a: u8(255)};
    const card = Rect(x, y, inner, row - 8.0);
    <Box session={session} props={{key: u64(s32(1000) + index), bounds: card,
        fill: App.AppDark() ? dark : light, radius: 4.0}}/>;
    <Box session={session} props={{key: u64(s32(7000) + index),
        bounds: Rect(x, y, inner * fraction, 3.0), fill: fraction > 0.5 ? purple : orange}}/>;
    const service = TextUntilNul(account.issuer[:]);
    const name = TextUntilNul(account.name[:]);
    const textWidth = inner - 64.0;
    <Label session={session} id={u64(s32(2000) + index)} value={service === "" ? name : service}
        bounds={Rect(x + 20.0, y + 14.0, textWidth, 22.0)} size={s32(16)}/>;
    <Text session={session} props={{key: u64(s32(3000) + index), text: service === "" ? "" : name,
        bounds: Rect(x + 20.0, y + 38.0, textWidth, 18.0), size: s32(12),
        disabled: true, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    const codes = Auth.DisplayCodes(index, s64(now));
    const codeWidth = (inner - 40.0) * 0.6;
    const copyId = s32(4000) + index;
    if (<Button session={session} props={{key: u64(copyId), id: copyId, bounds: card,
        label: "Copy current code", invisible: true}}/>) {
        Auth.CopyCode(index, now);
    }
    <Label session={session} id={u64(s32(8000) + index)} value={TextUntilNul(codes.current[:])}
        bounds={Rect(x + 20.0, y + 70.0, codeWidth, 38.0)} size={s32(24)}/>;
    const previewX = x + 20.0 + codeWidth;
    const previewWidth = inner - 40.0 - codeWidth;
    <Text session={session} props={{key: u64(s32(5000) + index), text: "next",
        bounds: Rect(previewX, y + 72.0, previewWidth, 16.0), size: s32(12),
        disabled: true, align: TextAlign.TextAlignEnd}}/>;
    <Text session={session} props={{key: u64(s32(9000) + index), text: TextUntilNul(codes.next[:]),
        bounds: Rect(previewX, y + 90.0, previewWidth, 20.0), size: s32(14),
        disabled: true, align: TextAlign.TextAlignEnd}}/>;
    const editId = s32(6000) + index;
    if (<Button session={session} props={{key: u64(editId), id: editId, label: "Edit",
        bounds: Rect(x + inner - 40.0, y + 10.0, 32.0, 32.0), icon_shape: Edit.Shape, icon_only: true,
        tone: ButtonTone.ButtonToneNeutral, emphasis: ButtonEmphasis.ButtonEmphasisGhost}}/>) {
        Auth.OpenEdit(index);
    }
}

export function DrawCopyToast(session: Session, area: Rectangle, width: float32): void {
    const now = App.AppNow();
    if (now >= Auth.copy_toast_until || now < Auth.copy_toast_until - Auth.COPY_TOAST_SECONDS) {
        Auth.copy_toast_until = 0.0;
        return;
    }
    const wanted: float32 = Auth.usage_save_failed ? 350.0 : 218.0;
    const toastWidth = width < wanted ? width : wanted;
    const bounds = Rect(area.x + (area.width - toastWidth) * 0.5, area.y + area.height - 56.0, toastWidth, 40.0);
    const dark: Color = {r: u8(50), g: u8(47), b: u8(57), a: u8(255)};
    const light: Color = {r: u8(230), g: u8(223), b: u8(241), a: u8(255)};
    <Box session={session} props={{key: u64(50), bounds: bounds, fill: App.AppDark() ? dark : light, radius: 14.0}}/>;
    <Text session={session} props={{key: u64(51), bounds: bounds,
        text: Auth.usage_save_failed ? "Copied; could not save usage history" : "Copied to clipboard",
        size: s32(14), align: TextAlign.TextAlignCenter, vertical_align: TextAlign.TextAlignCenter}}/>;
}

interface ScreenProps { session: Session; area: Rectangle; left: float32; width: float32; }

function ListView(screen: ScreenProps): void {
    const session = screen.session;
    const area = screen.area;
    const left = screen.left;
    const width = screen.width;
    if (<Action session={session} id={s32(10)} label="Add account" bounds={Rect(left, area.y + 12.0, width, 40.0)} accent={true}/>) {
        Auth.OpenAdd();
        return;
    }
    const top = area.y + 64.0;
    const height = area.height - 72.0;
    const order: Auth.AccountOrder = {};
    const count = Auth.RankedAccounts(order.indices[:], s64(App.AppNow()));
    if (Auth.account_count === s32(0)) {
        <Label session={session} id={u64(11)} value="No accounts yet. Add one with its otpauth link or secret key."
            bounds={Rect(left, top, width, 24.0)} size={s32(14)}/>;
    } else if (count === s32(0)) {
        <Label session={session} id={u64(11)} value="No matching accounts" bounds={Rect(left, top, width, 24.0)} size={s32(14)}/>;
    }
    const row: float32 = 136.0;
    const scroll = <Scroll session={session} props={{key: u64(12), bounds: Rect(left, top, width, height),
        content_height: s32(float32(count) * row), scroll_offset: Auth.list_scroll, scale: 1.0}}/>;
    Auth.list_scroll = scroll.scroll_offset;
    if (scroll.opened) {
        const x = scroll.content.x;
        const inner = scroll.content.width - 10.0;
        for (let index = s32(0); index < count && Auth.view === s32(Auth.VIEW_LIST); index = index + s32(1)) {
            DrawRow(session, order.indices[index], x, scroll.content.y + float32(index) * row, inner, row);
        }
        End(session);
    }
}

function AddView(screen: ScreenProps): void {
    const session = screen.session;
    const left = screen.left;
    const width = screen.width;
    let y = screen.area.y + 12.0;
    <Label session={session} id={u64(20)} value="Paste otpauth links or an authenticator export"
        bounds={Rect(left, y, width, 20.0)} size={s32(14)}/>;
    <Field session={session} id={s32(Auth.FIELD_LINKS)} label="Links or export" placeholder="otpauth://totp/…"
        buffer={Auth.links[:]} bounds={Rect(left, y + 24.0, width, 40.0)} secure={true}/>;
    y += 76.0;
    // The host can read an export file or an image containing its QR code.
    const files = App.FileImportAvailable();
    const buttonWidth = files ? (width - 8.0) / 2.0 : width;
    if (<Action session={session} id={s32(21)} label="Import" bounds={Rect(left, y, buttonWidth, 40.0)} accent={true}/>) {
        Auth.ImportLinks();
    }
    if (files && <Action session={session} id={s32(25)} label="Import file"
        bounds={Rect(left + buttonWidth + 8.0, y, buttonWidth, 40.0)} accent={false}/>) {
        Auth.ImportFile();
    }
    y += 64.0;
    <Label session={session} id={u64(22)} value="Or enter the secret key" bounds={Rect(left, y, width, 20.0)} size={s32(14)}/>;
    y += 24.0;
    <Field session={session} id={s32(Auth.FIELD_ISSUER)} label="Service" placeholder="Service, such as GitHub"
        buffer={Auth.issuer[:]} bounds={Rect(left, y, width, 40.0)} secure={false}/>;
    y += 48.0;
    <Field session={session} id={s32(Auth.FIELD_NAME)} label="Account" placeholder="Account name or email"
        buffer={Auth.name[:]} bounds={Rect(left, y, width, 40.0)} secure={false}/>;
    y += 48.0;
    <Field session={session} id={s32(Auth.FIELD_SECRET)} label="Secret key" placeholder="Secret key"
        buffer={Auth.secret[:]} bounds={Rect(left, y, width, 40.0)} secure={true}/>;
    y += 56.0;
    const half = (width - 8.0) / 2.0;
    if (<Action session={session} id={s32(23)} label="Add" bounds={Rect(left, y, half, 40.0)} accent={true}/>) {
        Auth.SubmitAdd();
    }
    if (<Action session={session} id={s32(24)} label="Cancel" bounds={Rect(left + half + 8.0, y, half, 40.0)} accent={false}/>) {
        Auth.CancelAdd();
    }
    <Label session={session} id={u64(30)} value={TextUntilNul(Auth.status[:])}
        bounds={Rect(left, y + 48.0, width, 36.0)} size={s32(12)}/>;
}

function EditView(screen: ScreenProps): void {
    const session = screen.session;
    const left = screen.left;
    const width = screen.width;
    let y = screen.area.y + 12.0;
    <Field session={session} id={s32(Auth.FIELD_ISSUER)} label="Service" placeholder="Service, such as GitHub"
        buffer={Auth.issuer[:]} bounds={Rect(left, y, width, 40.0)} secure={false}/>;
    y += 48.0;
    <Field session={session} id={s32(Auth.FIELD_NAME)} label="Account" placeholder="Account name or email"
        buffer={Auth.name[:]} bounds={Rect(left, y, width, 40.0)} secure={false}/>;
    y += 56.0;
    <Label session={session} id={u64(40)} value="Websites where it signs in, such as github.com"
        bounds={Rect(left, y, width, 20.0)} size={s32(14)}/>;
    y += 24.0;
    <Field session={session} id={s32(Auth.FIELD_SITES)} label="Websites" placeholder="github.com"
        buffer={Auth.sites[:]} bounds={Rect(left, y, width, 40.0)} secure={false}/>;
    y += 56.0;
    <Label session={session} id={u64(30)} value={TextUntilNul(Auth.status[:])}
        bounds={Rect(left, y + 44.0, width, 20.0)} size={s32(12)}/>;
    const half = (width - 8.0) / 2.0;
    if (<Action session={session} id={s32(41)} label="Save" bounds={Rect(left, y, half, 40.0)} accent={true}/>) {
        Auth.SubmitEdit();
        return;
    }
    if (<Action session={session} id={s32(42)} label="Cancel" bounds={Rect(left + half + 8.0, y, half, 40.0)} accent={false}/>) {
        Auth.CancelEdit();
        return;
    }
    const pending = Auth.remove_pending;
    if (<Button session={session} props={{key: u64(43), id: s32(43), bounds: Rect(left, y + 64.0, width, 40.0),
        label: pending ? "Tap again to remove" : "Remove account",
        tone: pending ? ButtonTone.ButtonToneDanger : ButtonTone.ButtonToneNeutral,
        emphasis: pending ? ButtonEmphasis.ButtonEmphasisFilled : ButtonEmphasis.ButtonEmphasisSoft}}/>) {
        Auth.RequestRemove();
    }
}

export function Draw(session: Session, viewport: Rectangle, headerInset: float32): void {
    const header = Rect(viewport.x + headerInset, viewport.y + 8.0, viewport.width - headerInset - 16.0, 40.0);
    const area = Rect(viewport.x, viewport.y + 56.0, viewport.width, viewport.height - 56.0);
    if (Auth.view === s32(Auth.VIEW_LIST)) {
        if (Auth.search[s32(0)] !== u8(0)) {
            const clear = Rect(header.x + header.width - 56.0, header.y, 56.0, 40.0);
            header.width = header.width - 64.0;
            if (<Action session={session} id={s32(13)} label="Clear" bounds={clear} accent={false}/>) {
                Auth.ClearSearch();
            }
        }
        <Field session={session} id={s32(Auth.FIELD_SEARCH)} label="Search accounts" placeholder="Search accounts"
            buffer={Auth.search[:]} bounds={header} secure={false}/>;
    } else {
        <Label session={session} id={u64(14)} value={Auth.view === s32(Auth.VIEW_ADD) ? "Add account" : "Edit account"}
            bounds={header} size={s32(20)}/>;
    }
    const available = area.width - 32.0;
    const width = available > 520.0 ? float32(520.0) : available;
    const left = area.x + (area.width - width) * 0.5;
    if (Auth.view === s32(Auth.VIEW_ADD)) {
        <AddView session={session} area={area} left={left} width={width}/>;
    } else if (Auth.view === s32(Auth.VIEW_EDIT) && Auth.editing >= s32(0) && Auth.editing < Auth.account_count) {
        <EditView session={session} area={area} left={left} width={width}/>;
    } else {
        <ListView session={session} area={area} left={left} width={width}/>;
    }
    if (Auth.view === s32(Auth.VIEW_LIST)) {
        DrawCopyToast(session, area, width);
    } else {
        Auth.copy_toast_until = 0.0;
    }
    App.AppKeyboard(Auth.focused !== s32(0));
}

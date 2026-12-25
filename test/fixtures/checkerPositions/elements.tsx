declare global {
  namespace JSX {
    interface Element {
      built: true
    }
    interface ElementChildrenAttribute {
      children: {}
    }
    interface IntrinsicElements {
      box: { size?: number; children?: unknown }
      'my-box': { size?: number }
    }
  }
}

type Props<Value> = { value: Value; children?: unknown }
const Labelled = <Value,>(props: Props<Value>) => <box size={1} />
const parts = { Item: (props: { label: string }) => <my-box size={2} /> }

export const selfClosing = <Labelled value={1} />
export const withChildren = (
  <Labelled<string> value="a">
    <parts.Item label="b" />
    <box size={3}>text</box>
  </Labelled>
)

declare global {
  namespace JSX {
    interface Element {
      kind: 'element'
    }
    interface ElementChildrenAttribute {
      children: {}
    }
    interface IntrinsicElements {
      box: { size?: number; children?: unknown }
      'my-box': { size?: number; children?: unknown }
    }
  }
}

declare const React: {
  createElement(...args: unknown[]): JSX.Element
  Fragment: unknown
}

interface Props<Value> {
  value: Value
  children?: unknown
}

function Card(props: { heading: string; children?: unknown }): JSX.Element {
  return <box size={props.heading.length} />
}

const Labelled = <Value,>(props: Props<Value>): JSX.Element => {
  void props
  return <box size={1} />
}

class Panel {
  props!: { title: string; children?: unknown }
  render(): JSX.Element {
    return <box size={this.props.title.length} />
  }
}

const parts = {
  Item: (props: { label: string; children?: unknown }): JSX.Element => (
    <my-box size={props.label.length} />
  ),
}

export const tree = (
  <>
    <Card heading="leaf" />
    <Card heading="wrap">
      <Labelled value={1} />
      <Labelled<string> value="a">
        <Panel title="solo" />
        <Panel title="wrap">
          <parts.Item label="solo" />
          <parts.Item label="wrap">
            <box size={2}>
              <my-box size={3} />
            </box>
            <my-box size={4}>
              <box size={5} />
            </my-box>
          </parts.Item>
        </Panel>
      </Labelled>
    </Card>
  </>
)

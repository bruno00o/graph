import { describe, expectTypeOf, it } from 'vitest'
import type { AgentQueryOptions, AgentSnapshotOptions, GraphAgentOptions } from './agent'
import type {
  AnalysisOptions,
  CommunitiesOptions,
  ComponentsOptions,
  NodeRankOptions,
} from './analysis'
import type { DensityBundlingOptions } from './bundling'
import type {
  ZoomClusterEdgeOptions,
  ZoomClusterFollowOptions,
  ZoomClusterMarks,
  ZoomClusterOptions,
} from './clusters'
import type { CypherOptions } from './cypher'
import type {
  PersistPositionsOptions,
  PersistShapeFields,
  PersistShapesOptions,
  PresenceFields,
  PresenceSelection,
  ShowPresenceOptions,
} from './db'
import type {
  GraphDevtoolsOptions,
  GraphDevtoolsPluginOptions,
  GraphDevtoolsProps,
} from './devtools'
import type { GraphDevtoolsPanelProps } from './devtools/react'
import type {
  ShapeAddEdit,
  ShapeChangeEdit,
  ShapeEditFields,
  ShapeEditorOptions,
  ShapeEditorSnap,
} from './editor'
import type { ShapeEditorProps, UseShapeEditorOptions } from './editor/react'
import type { ShapeEditorViewOptions } from './editor/view'
import type { ExportOptions, ExportSize, PngExportOptions, SvgExportOptions } from './export'
import type {
  AttributeDeclaration,
  CsvReadOptions,
  CsvTables,
  CsvTypes,
  CsvWriteOptions,
  EdgeFields,
  GexfWriteOptions,
  GraphInfoInput,
  GraphInput,
  JsonGraphReadOptions,
  JsonGraphWriteOptions,
  NodeFields,
  ReadOptions,
  SchemaInput,
  WriteOptions,
} from './formats'
import type { CreateGraphOptions, ReadFontOptions } from './headless'
import type { HistoryEntry, HistoryFromOptions, HistoryValues } from './history'
import type {
  AggregateEdgeOptions,
  AnchorEdgeTarget,
  AnchorNodesTarget,
  AnchorNodeTarget,
  AnchorOptions,
  AnchorPlacement,
  AnchorPointTarget,
  AnchorStateTarget,
  AnchorTarget,
  BackgroundOptions,
  Badge,
  BadgeImage,
  BridgeOptions,
  ColorScale,
  ContainerOptions,
  EdgeEndOptions,
  EdgeEndsOptions,
  EdgeLabelOptions,
  EdgeMark,
  EdgeMergeOptions,
  EdgeOptions,
  EdgeScalesOptions,
  EdgeTarget,
  ElementKeysInput,
  FitOptions,
  FitPadding,
  GraphDefinitionOptions,
  GraphEventOptions,
  GroupOptions,
  HullGroupOptions,
  HullKeysOptions,
  HullLabelOptions,
  HullMarkOptions,
  HullOptions,
  HullStateOptions,
  HullStyle,
  InteractionOptions,
  KeyboardOptions,
  LabelOptions,
  LabelTextOptions,
  LassoOptions,
  Layout,
  LayoutComputeOptions,
  LayoutRunOptions,
  LensInput,
  LensOptions,
  LineWaypointsOptions,
  LiveSource,
  MountGraphOptions,
  NodeImage,
  NodeMark,
  NodeOptions,
  NodeScalesOptions,
  NodeStateStyle,
  NumberScale,
  PartialStateLook,
  PathOptions,
  PositionResetOptions,
  PositionSnapshotOptions,
  ReachOptions,
  ScalesOptions,
  ShapeLabelOptions,
  ShapeOptions,
  ShapeScalesOptions,
  SizeScale,
  SourceSubscription,
  SpreadOptions,
  StateBadges,
  StateHalo,
  StateKindStyles,
  StateLook,
  StateStyle,
  SupportStateOptions,
  SupportWalkOptions,
  TimeOptions,
  TimeSpan,
  TimeValue,
  TimeWindowInput,
  TransitionOptions,
  ViewLimitOptions,
  ViewOptions,
  WatchGraphsOptions,
} from './index'
import type {
  GridOptions,
  GridSpacing,
  LayersOptions,
  RadialOptions,
  RingsOptions,
} from './layouts'
import type { ChainsOptions } from './layouts/chains'
import type { ForceOptions, UntangleOptions } from './layouts/force'
import type {
  LegendEdgeSwatch,
  LegendEntry,
  LegendEntryGroup,
  LegendNodeSwatch,
  LegendOptions,
  LegendShapeSwatch,
  LegendViewOptions,
} from './legend'
import type { MapGraphOptions, MapPngOptions, MapSurfaceOptions } from './map'
import type { MapGraphProps } from './map/react'
import type { MinimapOptions } from './minimap'
import type {
  HoverPreviewDelays,
  HoverPreviewOpenOptions,
  HoverPreviewOptions,
  HoverPreviewSettings,
  SubgraphOptions,
} from './preview'
import type { UseHoverPreviewOptions } from './preview/react'
import type { ExplorationOptions } from './query'
import type {
  AnchorProps,
  GraphEventProps,
  GraphProps,
  LegendProps,
  MinimapProps,
  TimelineProps,
  UseGraphStateOptions,
  UseLegendOptions,
  UseTimelineOptions,
} from './react'
import type { ElbowRoutingOptions, OrthogonalRoutingOptions } from './routing'
import type { TiltOptions, TiltPlanesOptions } from './tilt'
import type {
  TimelineEvent,
  TimelineLabels,
  TimelineOptions,
  TimelineViewOptions,
} from './timeline'
import type { TwoWaysOptions, WaysOptions } from './ways'

interface Item {
  readonly id: string
  readonly group: string
  readonly parent: string | null
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

type Marks = NodeMark<Item, 'items'> | EdgeMark<Link, 'links'>

type OptionalKeys<T> = {
  [K in keyof T]-?: Partial<Pick<T, K>> extends Pick<T, K> ? K : never
}[keyof T]

type Refused<T> = T extends object
  ? {
      [K in OptionalKeys<T>]-?: { readonly [P in K]: undefined } extends Pick<T, K> ? never : K
    }[OptionalKeys<T>]
  : never

interface Inputs {
  AggregateEdgeOptions: AggregateEdgeOptions<Link>
  AgentQueryOptions: AgentQueryOptions
  AgentSnapshotOptions: AgentSnapshotOptions
  AnalysisOptions: AnalysisOptions<Marks>
  AnchorEdgeTarget: AnchorEdgeTarget<'muted'>
  AnchorNodesTarget: AnchorNodesTarget<'muted'>
  AnchorNodeTarget: AnchorNodeTarget<'muted'>
  AnchorOptions: AnchorOptions<'muted'>
  AnchorPlacement: AnchorPlacement
  AnchorPointTarget: AnchorPointTarget
  AnchorProps: AnchorProps<'muted'>
  AnchorStateTarget: AnchorStateTarget<'muted'>
  AnchorTarget: AnchorTarget<'muted'>
  AttributeDeclaration: AttributeDeclaration
  AutoPan: Exclude<InteractionOptions['autoPan'], boolean | undefined>
  ChainsOptions: ChainsOptions<Item>
  BackgroundOptions: BackgroundOptions
  Badge: Badge
  BadgeImage: BadgeImage
  Badges: NonNullable<NodeOptions<Item>['badges']>
  BridgeOptions: BridgeOptions
  ColorScale: ColorScale
  CommunitiesOptions: CommunitiesOptions<Marks>
  ComponentsOptions: ComponentsOptions<Marks>
  ContainerOptions: ContainerOptions<Item>
  CreateGraphOptions: CreateGraphOptions<'muted', Marks>
  CsvReadOptions: CsvReadOptions
  CsvTables: CsvTables
  CsvTypes: CsvTypes
  CsvWriteOptions: CsvWriteOptions<Item, Link>
  CypherOptions: CypherOptions
  DensityBundlingOptions: DensityBundlingOptions
  DevtoolsMessages: NonNullable<GraphDevtoolsOptions['messages']>
  EdgeEndOptions: EdgeEndOptions<Link>
  EdgeEndsOptions: EdgeEndsOptions<Link>
  EdgeFields: EdgeFields<Link>
  EdgeLabelOptions: EdgeLabelOptions<Link>
  EdgeMergeOptions: EdgeMergeOptions<Link>
  EdgeOptions: EdgeOptions<Link>
  EdgeScalesOptions: EdgeScalesOptions
  ElementKeysInput: ElementKeysInput
  ElbowRoutingOptions: ElbowRoutingOptions
  ExplorationOptions: ExplorationOptions<Item, Link>
  ExportOptions: ExportOptions
  ExportSize: ExportSize
  FitOptions: FitOptions
  FitPadding: FitPadding
  ForceOptions: ForceOptions
  GexfWriteOptions: GexfWriteOptions<Item, Link>
  GraphAgentOptions: GraphAgentOptions
  GraphDefinitionOptions: GraphDefinitionOptions<'muted', Marks>
  GraphDevtoolsOptions: GraphDevtoolsOptions
  GraphDevtoolsPanelProps: GraphDevtoolsPanelProps
  GraphDevtoolsPluginOptions: GraphDevtoolsPluginOptions
  GraphDevtoolsProps: GraphDevtoolsProps
  GraphEventOptions: GraphEventOptions
  GraphEventProps: GraphEventProps<Marks>
  GraphInfoInput: GraphInfoInput
  GraphInput: GraphInput<Item, Link>
  GraphProps: GraphProps<'muted', Marks>
  GridOptions: GridOptions<Item>
  GridSpacing: GridSpacing
  GroupOptions: GroupOptions<Item>
  HistoryEntry: HistoryEntry<HistoryValues<Item>>
  HistoryFromOptions: HistoryFromOptions<Item>
  HistoryValues: HistoryValues<Item>
  HoverPreviewDelays: HoverPreviewDelays
  HoverPreviewOpenOptions: HoverPreviewOpenOptions
  HoverPreviewOptions: HoverPreviewOptions<Marks>
  HoverPreviewSettings: HoverPreviewSettings<Marks>
  HullGroupOptions: HullGroupOptions<Item>
  HullKeysOptions: HullKeysOptions
  HullLabelOptions: HullLabelOptions<string, string>
  HullMarkOptions: HullMarkOptions<Item>
  HullOptions: HullOptions<Item, 'muted'>
  HullStateOptions: HullStateOptions<'muted'>
  HullStyle: HullStyle<string>
  InteractionOptions: InteractionOptions
  JsonGraphReadOptions: JsonGraphReadOptions
  JsonGraphWriteOptions: JsonGraphWriteOptions<Item, Link>
  LabelOptions: LabelOptions<Item>
  LabelTextOptions: LabelTextOptions<Item>
  LayersOptions: LayersOptions<Item, Link>
  Layout: Layout<Item>
  LayoutComputeOptions: LayoutComputeOptions
  LayoutRunOptions: LayoutRunOptions
  LegendEdgeSwatch: LegendEdgeSwatch
  LegendEntry: LegendEntry<Marks>
  LegendEntryGroup: LegendEntryGroup<Marks>
  LegendNodeSwatch: LegendNodeSwatch
  LegendOptions: LegendOptions<'muted', Marks>
  LegendProps: LegendProps<'muted'>
  LegendShapeSwatch: LegendShapeSwatch
  LegendTitles: NonNullable<LegendViewOptions['titles']>
  LegendViewOptions: LegendViewOptions<Marks>
  KeyboardOptions: KeyboardOptions
  LassoOptions: LassoOptions
  LensInput: LensInput
  LensOptions: LensOptions
  LineWaypointsOptions: LineWaypointsOptions
  LiveSource: LiveSource<Item>
  MapGraphOptions: MapGraphOptions<'muted', Marks>
  MapSurfaceOptions: MapSurfaceOptions
  MapGraphProps: MapGraphProps<'muted', Marks>
  MapPngOptions: MapPngOptions
  MinimapOptions: MinimapOptions
  MinimapProps: MinimapProps
  MountGraphOptions: MountGraphOptions<'muted', Marks>
  NodeFields: NodeFields<Item>
  NodeImage: NodeImage
  NodeStateStyle: NodeStateStyle
  NodeOptions: NodeOptions<Item>
  NodeRankOptions: NodeRankOptions<Marks>
  NodeScalesOptions: NodeScalesOptions
  NumberScale: NumberScale
  OrthogonalRoutingOptions: OrthogonalRoutingOptions
  PartialStateLook: PartialStateLook
  PathOptions: PathOptions<Marks>
  PersistPositionsOptions: PersistPositionsOptions<Item, string, 'muted'>
  PersistShapeFields: PersistShapeFields<Item>
  PersistShapesOptions: PersistShapesOptions<Item, string, Marks>
  PngExportOptions: PngExportOptions
  PositionResetOptions: PositionResetOptions
  PositionSnapshotOptions: PositionSnapshotOptions
  PresenceFields: PresenceFields<Item>
  PresenceSelection: PresenceSelection
  RadialOptions: RadialOptions
  ReachOptions: ReachOptions<Marks>
  ReadFontOptions: ReadFontOptions
  ReadOptions: ReadOptions
  RingsOptions: RingsOptions<Item>
  ScalesOptions: ScalesOptions
  ShapeAddEdit: ShapeAddEdit<Marks>
  ShapeChangeEdit: ShapeChangeEdit<Marks>
  ShapeEditFields: ShapeEditFields<Item>
  ShapeEditorOptions: ShapeEditorOptions<Marks>
  ShapeEditorProps: ShapeEditorProps<'muted', Marks>
  ShapeEditorSnap: ShapeEditorSnap
  ShapeEditorViewOptions: ShapeEditorViewOptions
  ShapeLabelOptions: ShapeLabelOptions<Item>
  ShapeOptions: ShapeOptions<Item>
  ShapeScalesOptions: ShapeScalesOptions
  ShowPresenceOptions: ShowPresenceOptions<Item, string, 'muted'>
  SizeScale: SizeScale
  SourceSubscription: SourceSubscription
  SpreadOptions: SpreadOptions
  SchemaInput: SchemaInput
  StateBadges: StateBadges
  StateHalo: StateHalo
  StateKindStyles: StateKindStyles
  StateLook: StateLook
  StateStyle: StateStyle
  SupportStateOptions: SupportStateOptions<'muted'>
  SupportWalkOptions: SupportWalkOptions
  TiltOptions: TiltOptions
  TiltPlanesOptions: TiltPlanesOptions
  SvgExportOptions: SvgExportOptions
  TimelineEvent: TimelineEvent
  TimelineLabels: TimelineLabels
  TimelineOptions: TimelineOptions
  TimelineProps: TimelineProps
  TimelineViewOptions: TimelineViewOptions
  TimeOptions: TimeOptions
  TimeSpan: TimeSpan
  TimeValue: TimeValue
  TimeWindowInput: TimeWindowInput
  SubgraphOptions: SubgraphOptions
  TransitionOptions: TransitionOptions
  TwoWaysOptions: TwoWaysOptions<Marks>
  UntangleOptions: UntangleOptions
  UseGraphStateOptions: UseGraphStateOptions<number>
  UseHoverPreviewOptions: UseHoverPreviewOptions<'muted', Marks>
  UseLegendOptions: UseLegendOptions<'muted', Marks>
  UseShapeEditorOptions: UseShapeEditorOptions<'muted', Marks>
  UseTimelineOptions: UseTimelineOptions
  ViewLimitOptions: ViewLimitOptions
  ViewOptions: ViewOptions
  WatchGraphsOptions: WatchGraphsOptions
  WaysOptions: WaysOptions<Marks>
  WriteOptions: WriteOptions<Item, Link>
  Zoom: Exclude<InteractionOptions['zoom'], boolean | undefined>
  ZoomClusterEdgeOptions: ZoomClusterEdgeOptions<Item, Link>
  ZoomClusterFollowOptions: ZoomClusterFollowOptions<Item>
  ZoomClusterMarks: ZoomClusterMarks<Marks>
  ZoomClusterOptions: ZoomClusterOptions<Item>
}

describe('input types', () => {
  it('accept undefined on every optional property', () => {
    expectTypeOf<{ [K in keyof Inputs]: Refused<Inputs[K]> }>().toEqualTypeOf<{
      [K in keyof Inputs]: never
    }>()
  })

  it('catch an optional property that refuses undefined', () => {
    expectTypeOf<
      Refused<{ readonly a?: number; readonly b?: number | undefined }>
    >().toEqualTypeOf<'a'>()
    expectTypeOf<Refused<EdgeTarget<Link>>>().toEqualTypeOf<'aggregate' | 'end' | 'direction'>()
  })
})

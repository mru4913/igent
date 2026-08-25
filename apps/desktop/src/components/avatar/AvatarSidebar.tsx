import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { ActionPanel } from "./panels/ActionPanel"
import { BlendshapeManager } from "./panels/BlendshapeManager"
import { ExpressionPanel } from "./panels/ExpressionPanel"
import { InteractionPanel } from "./panels/InteractionPanel"
import { ModelPanel } from "./panels/ModelPanel"
import { ModPanel } from "./panels/ModPanel"
import { PetPanel } from "./panels/PetPanel"
import { ScenePanel } from "./panels/ScenePanel"

export function AvatarSidebar() {
  return (
    <Tabs
      defaultValue="model"
      className="flex h-full w-full min-w-[280px] max-w-[360px] flex-col border-l border-border/60 bg-background/95 backdrop-blur"
    >
      <TabsList className="m-2 grid h-9 shrink-0 grid-cols-4 gap-0.5">
        <TabsTrigger value="model" className="text-xs">模型</TabsTrigger>
        <TabsTrigger value="expression" className="text-xs">表情</TabsTrigger>
        <TabsTrigger value="blendshape" className="text-xs">形变</TabsTrigger>
        <TabsTrigger value="action" className="text-xs">动作</TabsTrigger>
      </TabsList>
      <TabsList className="mx-2 mb-2 grid h-9 shrink-0 grid-cols-4 gap-0.5">
        <TabsTrigger value="interaction" className="text-xs">互动</TabsTrigger>
        <TabsTrigger value="scene" className="text-xs">场景</TabsTrigger>
        <TabsTrigger value="mod" className="text-xs">Mod</TabsTrigger>
        <TabsTrigger value="pet" className="text-xs">桌宠</TabsTrigger>
      </TabsList>

      <div className="min-h-0 flex-1 overflow-hidden">
        <TabsContent value="model" className="m-0 h-full">
          <ModelPanel />
        </TabsContent>
        <TabsContent value="expression" className="m-0 h-full">
          <ExpressionPanel />
        </TabsContent>
        <TabsContent value="blendshape" className="m-0 h-full">
          <BlendshapeManager />
        </TabsContent>
        <TabsContent value="action" className="m-0 h-full">
          <ActionPanel />
        </TabsContent>
        <TabsContent value="interaction" className="m-0 h-full">
          <InteractionPanel />
        </TabsContent>
        <TabsContent value="scene" className="m-0 h-full">
          <ScenePanel />
        </TabsContent>
        <TabsContent value="mod" className="m-0 h-full">
          <ModPanel />
        </TabsContent>
        <TabsContent value="pet" className="m-0 h-full">
          <PetPanel />
        </TabsContent>
      </div>
    </Tabs>
  )
}

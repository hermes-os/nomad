import { Head, usePage } from '@inertiajs/react'
import ChatComponent from '~/components/chat'

export default function Chat(props: { settings: { chatSuggestionsEnabled: boolean } }) {
  const { aiAssistantName } = usePage<{ aiAssistantName: string }>().props
  return (
    <div className="w-full h-full">
      <Head title={aiAssistantName} />
      {/* The conversation's title is the visible heading (h2); the page still needs its h1. */}
      <h1 className="sr-only">{aiAssistantName}</h1>
      <ChatComponent enabled={true} suggestionsEnabled={props.settings.chatSuggestionsEnabled} />
    </div>
  )
}

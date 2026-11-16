import {
  Action,
  ActionPanel,
  Clipboard,
  closeMainWindow,
  confirmAlert,
  Form,
  getPreferenceValues,
  LocalStorage,
  getSelectedText,
  openExtensionPreferences,
  popToRoot,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import { useEffect, useRef, useState } from "react";
import { Layout, LAYOUTS, networkShares, songPath, volumeOf } from "./destination";
import { albumArtistOf, fileComment, SongTags, suggestTags, videoIdOf, VideoInfo, watchUrl } from "./tags";
import { browserName, lookupFailureOf, SignInBrowser, signInQuestion } from "./sign-in";
import { doneLink, mountTable, probe, startCapture } from "./worker";

type Preferences = {
  musicLibrary: string;
  captureFolder: string;
  layout: Layout;
  mixAlbum: string;
  grouping: string;
  signInBrowser: SignInBrowser;
};

type Problem = { text: string; fix?: "sign-in" | "settings" };

const LOOKUP_DELAY_MS = 500;

type Remembered = { layout: Layout; customFolder?: string };

const rememberKey = (info: VideoInfo) => `destination:${info.channelUrl || info.channel}`;

async function recall(info: VideoInfo): Promise<Remembered | undefined> {
  const saved = await LocalStorage.getItem<string>(rememberKey(info));
  if (!saved) return undefined;
  const remembered = JSON.parse(saved) as Remembered;
  return LAYOUTS.some((option) => option.value === remembered.layout) ? remembered : undefined;
}

async function learnShares(): Promise<Record<string, string>> {
  const known = JSON.parse((await LocalStorage.getItem<string>("shares")) ?? "{}") as Record<string, string>;
  const shares = { ...known, ...networkShares(await mountTable()) };
  await LocalStorage.setItem("shares", JSON.stringify(shares));
  return shares;
}

async function initialUrl(): Promise<string> {
  const selected = await getSelectedText().catch(() => "");
  if (videoIdOf(selected)) return selected.trim();
  const clipboard = (await Clipboard.readText()) ?? "";
  return videoIdOf(clipboard) ? clipboard.trim() : "";
}

export default function Command() {
  const preferences = getPreferenceValues<Preferences>();
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<VideoInfo>();
  const [tags, setTags] = useState<SongTags>({
    artist: "",
    albumArtist: "",
    title: "",
    album: "",
    year: "",
    comment: "",
    art: "",
    tracklist: "",
  });
  const [layout, setLayout] = useState<Layout>(preferences.layout);
  const [customFolder, setCustomFolder] = useState<string[]>([]);
  const [isRemembered, setIsRemembered] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [signedInId, setSignedInId] = useState<string>();
  const askedIds = useRef(new Set<string>());
  const currentId = useRef<string | undefined>(undefined);
  const browser = preferences.signInBrowser;
  const cookiesFor = (id: string) => (id === signedInId ? browser : "none");

  function showFailure(id: string, message: string, usedSignIn: boolean) {
    const failure = lookupFailureOf(message);
    if (failure.kind !== "sign-in") return setProblem({ text: failure.message });
    if (browser === "none") {
      return setProblem({
        text: `${failure.title}. Set a Sign-in Browser to retry with your YouTube sign-in.`,
        fix: "settings",
      });
    }
    const name = browserName(browser);
    if (usedSignIn) {
      return setProblem({
        text: `${failure.title}: still blocked with your ${name} sign-in. Check that ${name} is signed in to YouTube, and allow Keychain access if macOS asks.`,
      });
    }
    setProblem({ text: `${failure.title}.`, fix: "sign-in" });
    if (askedIds.current.has(id)) return;
    askedIds.current.add(id);
    confirmAlert({
      title: failure.title,
      message: signInQuestion(browser),
      primaryAction: { title: `Retry with ${name}` },
      dismissAction: { title: "Cancel" },
    }).then((yes) => yes && currentId.current === id && setSignedInId(id));
  }

  useEffect(() => {
    initialUrl().then(setUrl);
    learnShares();
  }, []);

  useEffect(() => {
    const id = videoIdOf(url);
    currentId.current = id;
    if (id && id === info?.id) return;
    setInfo(undefined);
    setProblem(undefined);
    if (!id) return;
    let cancelled = false;
    let lookup: ReturnType<typeof probe> | undefined;
    const timer = setTimeout(() => {
      setIsLoading(true);
      lookup = probe(watchUrl(id), cookiesFor(id));
      lookup.result
        .then(async (found) => {
          const remembered = await recall(found);
          if (cancelled) return;
          setInfo(found);
          setTags(suggestTags(found, preferences.mixAlbum));
          setLayout(remembered?.layout ?? preferences.layout);
          setCustomFolder(remembered?.customFolder ? [remembered.customFolder] : []);
          setIsRemembered(Boolean(remembered));
        })
        .catch((e: Error) => !cancelled && showFailure(id, e.message, cookiesFor(id) !== "none"))
        .finally(() => !cancelled && setIsLoading(false));
    }, LOOKUP_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      lookup?.stop();
      setIsLoading(false);
    };
  }, [url, signedInId]);

  async function capture(chosen: Layout) {
    if (!info) return;
    try {
      const destination = songPath(chosen, tags, {
        library: preferences.musicLibrary,
        captureFolder: preferences.captureFolder,
        customFolder: customFolder[0],
      });
      await startCapture({
        ...tags,
        comment: fileComment(tags),
        url: info.webpageUrl,
        description: info.description,
        albumArtist: albumArtistOf(tags),
        destination,
        share: (await learnShares())[volumeOf(destination)] ?? "",
        volume: volumeOf(destination),
        cookies: cookiesFor(info.id),
        grouping: preferences.grouping.trim(),
        id: info.id,
        doneLink: doneLink(),
      });
      await LocalStorage.setItem(
        rememberKey(info),
        JSON.stringify({ layout: chosen, customFolder: chosen === "custom" ? customFolder[0] : undefined }),
      );
      await showHUD(`Capturing ${tags.artist} – ${tags.title}. You will see a message when it is done.`);
      await closeMainWindow();
      await popToRoot();
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Could not start capture", message: (e as Error).message });
    }
  }

  const field = (key: keyof SongTags) => ({
    value: tags[key],
    onChange: (value: string) => setTags((current) => ({ ...current, [key]: value })),
  });

  return (
    <Form
      isLoading={isLoading}
      actions={
        info ? (
          <ActionPanel>
            <Action.SubmitForm title="Capture Song" onSubmit={() => capture(layout)} />
            <ActionPanel.Section title="Capture To">
              {LAYOUTS.filter((option) => option.value !== "custom").map((option) => (
                <Action.SubmitForm
                  key={option.value}
                  title={`Capture to ${option.title}`}
                  onSubmit={() => capture(option.value)}
                />
              ))}
              <Action title="Choose a Folder…" onAction={() => setLayout("custom")} />
            </ActionPanel.Section>
          </ActionPanel>
        ) : problem?.fix === "sign-in" && browser !== "none" ? (
          <ActionPanel>
            <Action
              title={`Retry with ${browserName(browser)} Sign-In`}
              onAction={() => setSignedInId(currentId.current)}
            />
          </ActionPanel>
        ) : problem?.fix === "settings" ? (
          <ActionPanel>
            <Action title="Open Extension Settings" onAction={openExtensionPreferences} />
          </ActionPanel>
        ) : undefined
      }
    >
      <Form.TextField
        id="url"
        title="YouTube URL"
        placeholder="https://www.youtube.com/watch?v=…"
        value={url}
        onChange={setUrl}
      />
      {problem && <Form.Description title="Error" text={problem.text} />}
      {info && (
        <>
          <Form.Description title="Video" text={`${info.title}\n${info.channel}`} />
          <Form.Separator />
          <Form.TextField id="artist" title="Artist" placeholder="Artist name" {...field("artist")} />
          <Form.TextField
            id="albumArtist"
            title="Album Artist"
            placeholder={tags.artist ? `Same as Artist: ${tags.artist}` : "Same as Artist"}
            info="Leave blank to use the Artist. Artist folders are named after this."
            {...field("albumArtist")}
          />
          <Form.TextField id="title" title="Title" placeholder="Song title" {...field("title")} />
          <Form.TextField id="album" title="Album" placeholder="Album name" {...field("album")} />
          <Form.TextField id="year" title="Year" placeholder="YYYY" {...field("year")} />
          <Form.TextArea id="comment" title="Comment" placeholder="Notes saved in the file" {...field("comment")} />
          <Form.TextField id="art" title="Art" placeholder="Artwork credit" {...field("art")} />
          <Form.TextArea
            id="tracklist"
            title="Tracklist"
            placeholder="From the video's chapters"
            {...field("tracklist")}
          />
          <Form.Separator />
          <Form.Dropdown
            id="layout"
            title="Save To"
            info={isRemembered ? `Remembered from your last capture from ${info.channel}` : undefined}
            value={layout}
            onChange={(value) => setLayout(value as Layout)}
          >
            {LAYOUTS.map((option) => (
              <Form.Dropdown.Item key={option.value} value={option.value} title={option.title} />
            ))}
          </Form.Dropdown>
          {layout === "custom" && (
            <Form.FilePicker
              id="customFolder"
              title="Folder"
              canChooseDirectories
              canChooseFiles={false}
              allowMultipleSelection={false}
              value={customFolder}
              onChange={setCustomFolder}
            />
          )}
        </>
      )}
    </Form>
  );
}

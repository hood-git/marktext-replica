package cn.mcode.marktext;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.WebView;
import org.json.JSONArray;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** Read only the image paths named by a Markdown import, within a user-granted tree. */
final class PictureFolder {
    static final int PICK = 1004;
    private final Activity activity;
    private final WebView view;
    private final ContentResolver resolver;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile Uri[] files;
    private volatile boolean closed;
    private Job picking;
    private static final int MB=1024*1024;
    private static final String[] COLUMNS = {
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_DOCUMENT_ID
    };

    PictureFolder(Activity activity,WebView view) {
        this.activity=activity;
        this.view=view;
        resolver=activity.getContentResolver();
    }

    void selected(Uri[] selection) { files=selection; }
    void close() { closed=true; files=null; worker.shutdownNow(); }

    void request(String key,int index,String name,String paths,boolean ask) {
        if(closed || key==null || !key.matches("[0-9]+"))return;
        Uri[] selection=files;
        Uri doc=selection!=null && index>=0 && index<selection.length?selection[index]:null;
        Job job=new Job(key,doc,name,paths);
        if(!ask) {worker.execute(()->job.run(null));return;}
        activity.runOnUiThread(()->{
            if(closed)return;
            if(picking!=null){job.done();return;}
            picking=job;
            try {
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                activity.startActivityForResult(pick,PICK);
            }catch(Exception e){picking=null;job.done();}
        });
    }

    void result(Uri tree) {
        Job job=picking;
        picking=null;
        if(job==null || closed)return;
        if(tree==null)job.done();
        else worker.execute(()->job.run(tree));
    }

    private final class Job {
        final String key,name,paths;
        final Uri doc;
        final Map<Uri,Map<String,Uri>> listing=new HashMap<>();
        int budget=88*MB;
        Job(String key,Uri doc,String name,String paths){
            this.key=key;this.doc=doc;this.name=name;this.paths=paths;
        }
        void done(){
            view.post(()->{if(!closed)view.evaluateJavascript(
                "window.__pictureResult && window.__pictureResult("+key+",-1,'')",null);});
        }

        // Bound the queue to a single chunk even when a cloud provider is slow.
        boolean send(int index,String chunk) throws InterruptedException {
            if(closed)return false;
            CountDownLatch ack=new CountDownLatch(1);
            view.post(()->{
                if(!closed)view.evaluateJavascript("window.__pictureResult && window.__pictureResult("+
                    key+","+index+",'"+chunk+"')",value->ack.countDown());
            });
            return ack.await(12,TimeUnit.SECONDS);
        }

        Uri child(Uri parent,String part) {
            if(parent==null || !valid(part))return null;
            Map<String,Uri> children=listing.get(parent);
            if(children==null) {
                children=new HashMap<>();
                listing.put(parent,children);
                Uri list=DocumentsContract.buildChildDocumentsUriUsingTree(parent,DocumentsContract.getDocumentId(parent));
                try(Cursor cur=resolver.query(list,COLUMNS,null,null,null)){
                    if(cur==null)return null;
                    while(cur.moveToNext() && children.size()<15000){
                        String n=cur.getString(0);
                        children.put(n,children.containsKey(n)?null:
                            DocumentsContract.buildDocumentUriUsingTree(parent,cur.getString(1)));
                    }
                }catch(Exception ignored){return null;}
            }
            return children.get(part);
        }

        // A previously granted directory is used only if it actually contains
        // the picked document. Never search other folders by image basename.
        List<String> parent(Uri tree,Uri root) throws Exception {
            if(doc==null || !valid(name))return null;
            List<String> base=new ArrayList<>();
            boolean same=tree.getAuthority().equals(doc.getAuthority()) &&
                DocumentsContract.isDocumentUri(activity,doc);
            String id=same?DocumentsContract.getDocumentId(doc):"";
            String folder=DocumentsContract.getTreeDocumentId(tree);
            Uri node=root;
            if("com.android.externalstorage.documents".equals(tree.getAuthority()) && same){
                String prefix=folder.endsWith(":")?folder:folder+"/";
                if(!id.startsWith(prefix))return null;
                String[] rel=id.substring(prefix.length()).split("/");
                for(int i=0;i<rel.length-1;i++){
                    node=child(node,rel[i]);
                    if(node==null)return null;
                    base.add(rel[i]);
                }
            }
            Uri found=child(node,name);
            if(found==null)return null;
            if(same)return id.equals(DocumentsContract.getDocumentId(found))?base:null;
            // The Recents / Downloads provider may expose a different URI.
            try(InputStream a=resolver.openInputStream(doc);InputStream b=resolver.openInputStream(found)){
                if(a==null || b==null)return null;
                java.io.BufferedInputStream left=new java.io.BufferedInputStream(a);
                java.io.BufferedInputStream right=new java.io.BufferedInputStream(b);
                for(int i=0;i<=5*MB;i++){
                    int value=left.read();
                    if(value!=right.read())return null;
                    if(value==-1)return base;
                }
            }
            return null;
        }

        Uri resolve(Uri root,List<String> base,String path) {
            if(path.startsWith("/") || path.contains(":") || path.length()>2048 ||
                !path.matches("(?i).+\\.(png|jpe?g|gif|webp|bmp|avif|svg)"))return null;
            List<String> parts=new ArrayList<>(base);
            for(String part:path.split("/")){
                if(part.equals(".")||part.isEmpty())continue;
                if(part.equals("..")){
                    if(parts.isEmpty())return null;
                    parts.remove(parts.size()-1);
                }else if(valid(part))parts.add(part);
                else return null;
            }
            if(parts.size()>32)return null;
            Uri node=root;
            for(String part:parts){node=child(node,part);if(node==null)return null;}
            return node;
        }

        void run(Uri picked) {
            try{
                JSONArray refs=new JSONArray(paths);
                if(refs.length()>2000)return;
                List<Uri> trees=new ArrayList<>();
                if(picked!=null)trees.add(picked);
                else for(UriPermission p:resolver.getPersistedUriPermissions()){
                    if(p.isReadPermission() && DocumentsContract.isTreeUri(p.getUri()))trees.add(p.getUri());
                }
                for(Uri tree:trees){
                    if(closed)return;
                    Uri root=DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
                    List<String> base;
                    try{base=picked==null?parent(tree,root):new ArrayList<>();}
                    catch(Exception e){continue;}
                    if(base==null)continue;
                    boolean linked=false;
                    byte[] buf=new byte[96*1024];
                    for(int i=0;i<refs.length() && !closed && budget>0;i++){
                        Uri image=resolve(root,base,refs.optString(i));
                        if(image==null)continue;
                        try(InputStream stream=resolver.openInputStream(image)){
                            if(stream==null)continue;
                            int total=0,used=0;
                            while(true){
                                int got=stream.read(buf,used,buf.length-used);
                                if(got<0){
                                    if(used>0&&!send(i,Base64.encodeToString(buf,0,used,Base64.NO_WRAP)))return;
                                    if(total>0){
                                        if(!send(i,""))return;
                                        linked=true;
                                    }
                                    break;
                                }
                                total+=got;budget-=got;used+=got;
                                if(total>32*MB || budget<0)break;
                                if(used==buf.length){
                                    if(!send(i,Base64.encodeToString(buf,Base64.NO_WRAP)))return;
                                    used=0;
                                }
                            }
                        }catch(java.io.IOException|SecurityException ignored){}
                    }
                    if(linked){
                        if(picked!=null)resolver.takePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        return;
                    }
                }
            }catch(Exception ignored){/* A revoked grant must not prevent text import. */}
            finally{done();}
        }
    }
    private static boolean valid(String part){
        return part!=null&&!part.isEmpty()&&!part.equals("..")&&!part.equals(".")&&
            !part.contains("/")&&!part.contains("\\")&&!part.contains(":")&&!part.contains("\0");
    }
}

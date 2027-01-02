package cn.mcode.marktext;

import android.util.AtomicFile;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Keep the existing UTF-8 JSON file. Changes cross the WebView bridge once,
 * and the previous file remains usable until the new snapshot is complete. */
final class StateWriter {
    private static final ExecutorService io=Executors.newSingleThreadExecutor();
    private final AtomicFile file;
    private final WebView view;
    private Map<String,byte[]> docs=new HashMap<>();
    private volatile boolean closed;
    StateWriter(File target,WebView view) {
        this.file=new AtomicFile(target);
        this.view=view;
    }
    String read(){
        try {
            return io.submit(()->{
                try{return new String(file.readFully(),StandardCharsets.UTF_8);}
                catch(java.io.FileNotFoundException absent){return "";}
            }).get();
        }catch(Exception e){throw new IllegalStateException("state_read_failed",e);}
    }
    void close(){closed=true;}
    void save(String key,String header,String changes){
        if(closed || key==null || !key.matches("[0-9]+"))return;
        io.execute(()->{
            boolean ok;
            try{commit(new JSONObject(header),changes);ok=true;}
            catch(Exception problem){ok=false;}
            final String reply="window.__stateSaved && window.__stateSaved("+key+","+ok+")";
            if(!closed)view.post(()->{if(!closed)view.evaluateJavascript(reply,null);});
        });
    }
    private void commit(JSONObject header,String changes) throws Exception {
        JSONArray ids=header.getJSONArray("ids"), dirty=header.getJSONArray("dirty");
        String[] lines=changes.isEmpty()?new String[0]:changes.split("\n",-1);
        if(lines.length!=dirty.length())throw new IOException("incomplete patch");
        Map<String,byte[]> next=new HashMap<>();
        for(int i=0;i<lines.length;i++){
            String row=lines[i];
            if(!row.startsWith("{") || !row.endsWith("}"))throw new IOException("invalid row");
            next.put(dirty.getString(i),row.getBytes(StandardCharsets.UTF_8));
        }
        FileOutputStream stream=file.startWrite();
        try{
            BufferedOutputStream out=new BufferedOutputStream(stream,64*1024);
            out.write("{\"docs\":[".getBytes(StandardCharsets.UTF_8));
            for(int i=0;i<ids.length();i++){
                String id=ids.getString(i);
                byte[] bytes=next.get(id);
                if(bytes==null)bytes=docs.get(id);
                if(bytes==null)throw new IOException("missing document");
                if(i>0)out.write(',');
                out.write(bytes);
                next.put(id,bytes);
            }
            if(next.size()!=ids.length())throw new IOException("duplicate or unused row");
            String tail="],\"settings\":"+header.getJSONObject("settings").toString()+
                    ",\"activeId\":"+(header.isNull("activeId")?"null":JSONObject.quote(header.getString("activeId")))+"}";
            out.write(tail.getBytes(StandardCharsets.UTF_8));
            out.flush();
            stream.getFD().sync();
            file.finishWrite(stream);
            docs=next;
        }catch(Exception error){
            file.failWrite(stream);
            throw error;
        }
    }
}
